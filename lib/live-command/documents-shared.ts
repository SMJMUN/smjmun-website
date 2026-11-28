/** Client-safe document constants (shared by upload UI and server validation). */
export const MAX_DOCUMENT_BYTES = 4 * 1024 * 1024; // Vercel request bodies are capped at 4.5 MB
export const DOCUMENT_EXTENSIONS = ["pdf", "docx", "pptx", "odt", "doc", "rtf", "txt"] as const;
export const ACCEPT_ATTR = DOCUMENT_EXTENSIONS.map((e) => `.${e}`).join(",");
