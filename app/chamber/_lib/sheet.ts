"use client";

/**
 * Minimal spreadsheet reader for the awards marksheet: .xlsx (first sheet),
 * .csv and .tsv. No dependency — an .xlsx file is a zip of XML parts, which
 * the browser can inflate with DecompressionStream("deflate-raw").
 */

export type Grid = string[][];

export async function readSheet(file: File): Promise<Grid> {
  const name = file.name.toLowerCase();
  if (name.endsWith(".csv") || name.endsWith(".tsv") || name.endsWith(".txt") || file.type.startsWith("text/")) {
    return parseCsv(await file.text());
  }
  if (name.endsWith(".xls")) throw new Error("Old .xls files aren't supported — save the sheet as .xlsx or .csv.");
  return readXlsx(new Uint8Array(await file.arrayBuffer()));
}

// ─── CSV ──────────────────────────────────────────────────────────

export function parseCsv(text: string): Grid {
  const src = text.replace(/^﻿/, "");
  const firstLine = src.split(/\r?\n/, 1)[0] ?? "";
  const delim = (firstLine.match(/\t/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? "\t" : (firstLine.match(/;/g)?.length ?? 0) > (firstLine.match(/,/g)?.length ?? 0) ? ";" : ",";
  const rows: Grid = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) {
      if (c === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') q = false;
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === delim) {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (cell || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.map((r) => r.map((x) => x.trim())).filter((r) => r.some(Boolean));
}

// ─── XLSX ─────────────────────────────────────────────────────────

async function inflate(data: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream("deflate-raw");
  const out = new Blob([data as BlobPart]).stream().pipeThrough(ds);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

async function unzip(buf: Uint8Array): Promise<Map<string, () => Promise<string>>> {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  // End of central directory: scan back for 0x06054b50.
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("This doesn't look like an .xlsx file.");
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const files = new Map<string, () => Promise<string>>();
  const dec = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nlen = dv.getUint16(p + 28, true);
    const xlen = dv.getUint16(p + 30, true);
    const clen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = dec.decode(buf.subarray(p + 46, p + 46 + nlen));
    p += 46 + nlen + xlen + clen;
    const lnlen = dv.getUint16(local + 26, true);
    const lxlen = dv.getUint16(local + 28, true);
    const start = local + 30 + lnlen + lxlen;
    const raw = buf.subarray(start, start + csize);
    files.set(name, async () => dec.decode(method === 0 ? raw : await inflate(raw)));
  }
  return files;
}

function colIndex(ref: string): number {
  const letters = ref.match(/^[A-Z]+/)?.[0] ?? "A";
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

async function readXlsx(buf: Uint8Array): Promise<Grid> {
  const files = await unzip(buf);
  const xml = (s: string) => new DOMParser().parseFromString(s, "application/xml");
  const shared: string[] = [];
  const ss = files.get("xl/sharedStrings.xml");
  if (ss) {
    const doc = xml(await ss());
    for (const si of Array.from(doc.getElementsByTagName("si"))) {
      shared.push(Array.from(si.getElementsByTagName("t")).map((t) => t.textContent ?? "").join(""));
    }
  }
  // First worksheet in workbook order.
  let sheetPath = "xl/worksheets/sheet1.xml";
  const wb = files.get("xl/workbook.xml");
  const rels = files.get("xl/_rels/workbook.xml.rels");
  if (wb && rels) {
    const first = xml(await wb()).getElementsByTagName("sheet")[0];
    const rid = first?.getAttribute("r:id") ?? first?.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
    const rel = Array.from(xml(await rels()).getElementsByTagName("Relationship")).find((r) => r.getAttribute("Id") === rid);
    const target = rel?.getAttribute("Target");
    if (target) sheetPath = target.startsWith("/") ? target.slice(1) : `xl/${target.replace(/^\.\//, "")}`;
  }
  const sheet = files.get(sheetPath) ?? [...files.entries()].find(([k]) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k))?.[1];
  if (!sheet) throw new Error("The workbook has no sheets.");
  const doc = xml(await sheet());
  const grid: Grid = [];
  for (const r of Array.from(doc.getElementsByTagName("row"))) {
    const out: string[] = [];
    let auto = 0;
    for (const c of Array.from(r.getElementsByTagName("c"))) {
      const ref = c.getAttribute("r");
      const i = ref ? colIndex(ref) : auto;
      auto = i + 1;
      const t = c.getAttribute("t");
      const v = c.getElementsByTagName("v")[0]?.textContent ?? "";
      let val = v;
      if (t === "s") val = shared[Number(v)] ?? "";
      else if (t === "inlineStr") val = Array.from(c.getElementsByTagName("t")).map((x) => x.textContent ?? "").join("");
      else if (t === "b") val = v === "1" ? "TRUE" : "FALSE";
      out[i] = val.trim();
    }
    for (let i = 0; i < out.length; i++) out[i] ??= "";
    if (out.some(Boolean)) grid.push(out);
  }
  return grid;
}

// ─── Marksheet → seats ────────────────────────────────────────────

const NAME_HEAD = /^(country|countries|delegation|delegate|portfolio|member state|state|nation|allotment|allocation|name)s?$/i;
const SKIP_HEAD = /^(s\.?\s*no\.?|sr\.?\s*no\.?|serial|#|rank|position|total|grand total|sum|overall|remarks?|comment|school|email|phone|award)$/i;

export interface MarksImport {
  cols: string[];
  rows: { seat: string; name: string; values: Record<string, number | null> }[];
  unmatched: string[];
}

export function mapMarksheet(grid: Grid, seats: { id: string; name: string }[], match: (name: string) => string | null): MarksImport {
  if (grid.length < 2) throw new Error("The sheet needs a header row and at least one delegation.");
  const head = grid[0].map((h) => h.trim());
  let nameCol = head.findIndex((h) => NAME_HEAD.test(h));
  if (nameCol < 0) {
    // the first column that is mostly text
    nameCol = head.findIndex((_, i) => grid.slice(1).filter((r) => r[i] && Number.isNaN(Number(r[i]))).length >= (grid.length - 1) / 2);
  }
  if (nameCol < 0) throw new Error("Couldn't find the delegation/country column.");
  const markCols = head
    .map((h, i) => ({ h: h || `Column ${i + 1}`, i }))
    .filter(({ h, i }) => i !== nameCol && !SKIP_HEAD.test(h) && grid.slice(1).some((r) => r[i] !== undefined && r[i] !== "" && !Number.isNaN(Number(r[i]))));
  if (!markCols.length) throw new Error("No numeric mark columns found.");
  const rows: MarksImport["rows"] = [];
  const unmatched: string[] = [];
  const used = new Set<string>();
  for (const r of grid.slice(1)) {
    const name = (r[nameCol] ?? "").trim();
    if (!name) continue;
    const seat = match(name) ?? seats.find((s) => s.name.toLowerCase() === name.toLowerCase())?.id ?? null;
    if (!seat || used.has(seat)) {
      unmatched.push(name);
      continue;
    }
    used.add(seat);
    const values: Record<string, number | null> = {};
    for (const { h, i } of markCols) {
      const raw = (r[i] ?? "").trim();
      const n = Number(raw);
      values[h] = raw === "" || Number.isNaN(n) ? null : n;
    }
    rows.push({ seat, name, values });
  }
  return { cols: markCols.map((c) => c.h), rows, unmatched };
}
