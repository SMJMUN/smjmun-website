import { badRequest } from "./http";

export const IMAGE_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

/** Checks type, size and the file's real signature (not just its name). */
export function assertImage(image: ArrayBuffer, contentType: string, maxBytes: number, ideal: string) {
  if (!(IMAGE_TYPES as readonly string[]).includes(contentType)) throw badRequest("Use a JPG, PNG or WebP image.");
  if (image.byteLength === 0) throw badRequest("The image is empty.");
  if (image.byteLength > maxBytes) {
    throw badRequest(`The image is larger than ${Math.round(maxBytes / 1024 / 1024)} MB. Export a smaller JPG (${ideal} is ideal).`);
  }
  if (!looksLikeImage(new Uint8Array(image.slice(0, 12)), contentType)) throw badRequest("That file isn't a valid image.");
}

function looksLikeImage(b: Uint8Array, type: string) {
  if (type === "image/jpeg") return b[0] === 0xff && b[1] === 0xd8;
  if (type === "image/png") return b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47;
  if (type === "image/webp") return String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP";
  return false;
}
