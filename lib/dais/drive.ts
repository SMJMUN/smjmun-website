import { appendFile, mkdir, stat, writeFile } from "fs/promises";
import path from "path";
import { db } from "@/lib/db";

/**
 * Google Drive storage for Chamber recordings and papers.
 *
 * Layout:  smjmun / <conference> / <committee> / Day N / (recordings, "Papers" folder)
 *
 * Auth is one owner account's OAuth refresh token (so files count against that
 * account's Drive storage): GOOGLE_DRIVE_CLIENT_ID + GOOGLE_DRIVE_CLIENT_SECRET
 * (or, without them, GOOGLE_CLIENT_ID + GOOGLE_CLIENT_SECRET) and
 * GOOGLE_DRIVE_REFRESH_TOKEN (get it with `node --env-file=.env scripts/drive-auth.mjs`).
 * The app only ever touches files it created (scope drive.file).
 *
 * DRIVE_MOCK_DIR=<folder> swaps Drive for a local folder with the same layout
 * (used by tests, and handy to preview the structure).
 */

const ROOT_NAME = "smjmun";
const API = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3/files";
const FOLDER_MIME = "application/vnd.google-apps.folder";

export const driveMockDir = () => process.env.DRIVE_MOCK_DIR || "";
/** The OAuth client for Drive. Id and secret always come from the same pair. */
function driveClient(): { id: string; secret: string } | null {
  const e = process.env;
  if (e.GOOGLE_DRIVE_CLIENT_ID && e.GOOGLE_DRIVE_CLIENT_SECRET) return { id: e.GOOGLE_DRIVE_CLIENT_ID, secret: e.GOOGLE_DRIVE_CLIENT_SECRET };
  if (e.GOOGLE_CLIENT_ID && e.GOOGLE_CLIENT_SECRET) return { id: e.GOOGLE_CLIENT_ID, secret: e.GOOGLE_CLIENT_SECRET };
  return null;
}
export function driveEnabled() {
  return !!driveMockDir() || !!(driveClient() && process.env.GOOGLE_DRIVE_REFRESH_TOKEN);
}

/** A name that is safe as a Drive/file-system name. */
export function cleanName(s: string, fallback = "Untitled") {
  const t = s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, 100);
  return t || fallback;
}

let tokenCache: { v: string; exp: number } | null = null;
async function accessToken(): Promise<string> {
  if (tokenCache && tokenCache.exp > Date.now() + 30_000) return tokenCache.v;
  const client = driveClient();
  if (!client) throw new Error("Google Drive is not connected.");
  const r = await fetch("https://oauth2.googleapis.com/token", {
    signal: AbortSignal.timeout(15_000),
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: client.id,
      client_secret: client.secret,
      refresh_token: process.env.GOOGLE_DRIVE_REFRESH_TOKEN!,
      grant_type: "refresh_token",
    }),
  });
  const j = (await r.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error_description?: string };
  if (!r.ok || !j.access_token) throw new Error(`Google sign-in for Drive failed: ${j.error_description ?? r.status}`);
  tokenCache = { v: j.access_token, exp: Date.now() + (j.expires_in ?? 3000) * 1000 };
  return tokenCache.v;
}

export async function driveFetch(url: string, init: RequestInit = {}) {
  const r = await fetch(url, { signal: AbortSignal.timeout(45_000), ...init, headers: { ...(init.headers as Record<string, string>), authorization: `Bearer ${await accessToken()}` } });
  if (!r.ok) throw new Error(`Drive ${r.status}: ${(await r.text().catch(() => "")).slice(0, 200)}`);
  return r;
}

const q = (s: string) => s.replace(/\\/g, "\\\\").replace(/'/g, "\\'");

async function findOrCreateFolder(parentId: string | null, name: string): Promise<string> {
  const parent = parentId ?? "root";
  const found = await (await driveFetch(`${API}/files?` + new URLSearchParams({
    q: `name='${q(name)}' and '${parent}' in parents and mimeType='${FOLDER_MIME}' and trashed=false`,
    fields: "files(id)", pageSize: "1",
  }))).json() as { files?: { id: string }[] };
  if (found.files?.[0]) return found.files[0].id;
  const made = await (await driveFetch(`${API}/files?fields=id`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name, mimeType: FOLDER_MIME, parents: [parent] }),
  })).json() as { id: string };
  return made.id;
}

/**
 * Folder id for smjmun/<a>/<b>/..., created on first use. Ids are remembered in
 * the database; a folder someone deleted in Drive is re-created.
 */
export async function ensurePath(parts: string[]): Promise<string> {
  const names = [ROOT_NAME, ...parts.map((p) => cleanName(p))];
  if (driveMockDir()) {
    const dir = path.join(driveMockDir(), ...names);
    await mkdir(dir, { recursive: true });
    return dir;
  }
  let parent: string | null = null;
  for (let i = 0; i < names.length; i++) {
    const key = "folder:" + names.slice(0, i + 1).join("/").toLowerCase();
    const hit = await db.daisDriveItem.findUnique({ where: { key } });
    if (hit) {
      const ok = await driveFetch(`${API}/files/${hit.driveId}?fields=id,trashed`).then((r) => r.json() as Promise<{ trashed?: boolean }>).then((j) => !j.trashed).catch(() => false);
      if (ok) { parent = hit.driveId; continue; }
    }
    parent = await findOrCreateFolder(parent, names[i]);
    await db.daisDriveItem.upsert({ where: { key }, create: { key, driveId: parent }, update: { driveId: parent } });
  }
  return parent!;
}

export interface Uploaded { id: string; url: string | null }

/** Upload a file into a folder returned by ensurePath. */
export async function uploadFile(folder: string, name: string, mime: string, bytes: Buffer): Promise<Uploaded> {
  const fname = cleanName(name, "file");
  if (driveMockDir()) {
    const file = path.join(folder, fname);
    await writeFile(file, bytes);
    return { id: file, url: null };
  }
  const init = await driveFetch(`${UPLOAD}?uploadType=resumable&fields=id,webViewLink`, {
    method: "POST",
    headers: { "content-type": "application/json; charset=UTF-8", "x-upload-content-type": mime, "x-upload-content-length": String(bytes.length) },
    body: JSON.stringify({ name: fname, parents: [folder] }),
  });
  const loc = init.headers.get("location");
  if (!loc) throw new Error("Drive did not give an upload address.");
  const done = await driveFetch(loc, { method: "PUT", headers: { "content-type": mime, "content-length": String(bytes.length) }, body: new Uint8Array(bytes) });
  const j = (await done.json()) as { id: string; webViewLink?: string };
  return { id: j.id, url: j.webViewLink ?? null };
}

// ─── Growing upload (a recording is sent to Drive piece by piece) ─────

/** Drive wants every piece except the last to be a multiple of this many bytes. */
export const DRIVE_BLOCK = 256 * 1024;

/** Open a resumable upload and return its session address. */
export async function startResumable(folder: string, name: string, mime: string): Promise<string> {
  const fname = cleanName(name, "file");
  if (driveMockDir()) {
    const file = path.join(folder, fname);
    await writeFile(file, Buffer.alloc(0));
    return file;
  }
  const init = await driveFetch(`${UPLOAD}?uploadType=resumable&fields=id,webViewLink`, {
    method: "POST",
    headers: { "content-type": "application/json; charset=UTF-8", "x-upload-content-type": mime },
    body: JSON.stringify({ name: fname, parents: [folder] }),
  });
  const loc = init.headers.get("location");
  if (!loc) throw new Error("Drive did not give an upload address.");
  return loc;
}

/** What Drive holds of a growing upload. `file` is set once it is complete. */
export interface Sent { received: number; file: Uploaded | null }

async function readSent(r: Response): Promise<Sent> {
  if (r.status === 308) {
    const m = /bytes=0-(\d+)/.exec(r.headers.get("range") ?? "");
    return { received: m ? Number(m[1]) + 1 : 0, file: null };
  }
  if (r.status === 404 || r.status === 410) throw new Error("Drive no longer has this unfinished upload (they expire after a week).");
  if (!r.ok) throw new Error(`Drive ${r.status}: ${(await r.text().catch(() => "")).slice(0, 200)}`);
  const j = (await r.json()) as { id: string; webViewLink?: string };
  return { received: Infinity, file: { id: j.id, url: j.webViewLink ?? null } };
}

/**
 * Ask Drive how much of the upload it already has. Our own count can be behind
 * when a reply was lost, and sending the same bytes twice is refused.
 */
export async function uploadStatus(session: string): Promise<Sent> {
  if (driveMockDir()) return { received: (await stat(session)).size, file: null };
  return readSent(await fetch(session, { method: "PUT", headers: { "content-length": "0", "content-range": "bytes */*" }, signal: AbortSignal.timeout(15_000) }));
}

/**
 * Send the next piece. `bytes` starts at byte `start` of the file. Pass the
 * file's final size as `finalTotal` with the last piece; that returns the file.
 * Drive only shows the file in the folder after that last piece.
 */
export async function sendRange(session: string, bytes: Buffer, start: number, finalTotal: number | null): Promise<Sent> {
  if (driveMockDir()) {
    if (bytes.length) await appendFile(session, bytes);
    return { received: start + bytes.length, file: finalTotal != null ? { id: session, url: null } : null };
  }
  const range = bytes.length ? `bytes ${start}-${start + bytes.length - 1}/${finalTotal ?? "*"}` : `bytes */${finalTotal}`;
  return readSent(await fetch(session, { method: "PUT", headers: { "content-length": String(bytes.length), "content-range": range }, body: bytes.length ? new Uint8Array(bytes) : undefined, signal: AbortSignal.timeout(45_000) }));
}
