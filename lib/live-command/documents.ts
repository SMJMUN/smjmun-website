import { badRequest } from "./http";
import { MAX_DOCUMENT_BYTES } from "./documents-shared";

export { MAX_DOCUMENT_BYTES };

const TYPES: Record<string, { mime: string; magic?: number[][] }> = {
  pdf: { mime: "application/pdf", magic: [[0x25, 0x50, 0x44, 0x46]] },
  docx: { mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", magic: [[0x50, 0x4b]] },
  pptx: { mime: "application/vnd.openxmlformats-officedocument.presentationml.presentation", magic: [[0x50, 0x4b]] },
  odt: { mime: "application/vnd.oasis.opendocument.text", magic: [[0x50, 0x4b]] },
  doc: { mime: "application/msword", magic: [[0xd0, 0xcf, 0x11, 0xe0]] },
  rtf: { mime: "application/rtf", magic: [[0x7b, 0x5c, 0x72, 0x74, 0x66]] },
  txt: { mime: "text/plain" },
};


export function validateUpload(fileName: string, bytes: Uint8Array) {
  if (!bytes.length) throw badRequest("The file is empty.");
  if (bytes.length > MAX_DOCUMENT_BYTES) throw badRequest("Files must be 4 MB or smaller.");
  const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
  const t = TYPES[ext];
  if (!t) throw badRequest("Upload a PDF, Word (.docx/.doc), ODT, RTF, PowerPoint (.pptx) or text file.");
  if (t.magic && !t.magic.some((sig) => sig.every((b, i) => bytes[i] === b))) {
    throw badRequest(`The file content does not match its .${ext} extension.`);
  }
  if (ext === "txt" && bytes.subarray(0, 4096).includes(0)) {
    throw badRequest("Text files must not contain binary data.");
  }
  return { mime: t.mime, ext };
}

export function safeFileName(name: string) {
  const cleaned = name
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_")
    .replace(/\s+/g, " ")
    .trim()
    .slice(-150);
  return cleaned || "document";
}

export function contentDisposition(name: string, inline = false) {
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "'");
  return `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}
