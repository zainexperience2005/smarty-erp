/**
 * Receipts and attachments (Phase 4.4). Shared by the upload route, the engine and the screens.
 * Files live in the private Neon Object Storage bucket; Postgres keeps only the key and metadata.
 */
export type Attachment = {
  id: string;
  key: string;
  name: string;
  content_type: string;
  size: number;
  document: string | null;
  uploader: string;
  created: string;
};

/** Vercel functions accept request bodies up to ~4.5 MB, so uploads go through the app capped at 4 MB. */
export const MAX_ATTACHMENT_BYTES = 4 * 1024 * 1024;
export const MAX_ATTACHMENTS_PER_DOCUMENT = 20;

export const ATTACHMENT_TYPES: Record<string, string> = {
  "application/pdf": "PDF",
  "image/jpeg": "JPEG image",
  "image/png": "PNG image",
  "image/webp": "WEBP image",
  "image/heic": "HEIC photo",
};
export const ATTACHMENT_ACCEPT = Object.keys(ATTACHMENT_TYPES).join(",") + ",.heic";

/** The real type of a file from its first bytes (the browser-sent type is not trusted). */
export function sniffType(bytes: Uint8Array): string | null {
  const at = (i: number, ...b: number[]) => b.every((x, j) => bytes[i + j] === x);
  const ascii = (i: number, s: string) => at(i, ...[...s].map((c) => c.charCodeAt(0)));
  if (ascii(0, "%PDF-")) return "application/pdf";
  if (at(0, 0xff, 0xd8, 0xff)) return "image/jpeg";
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return "image/png";
  if (ascii(0, "RIFF") && ascii(8, "WEBP")) return "image/webp";
  if (ascii(4, "ftyp") && ["heic", "heix", "hevc", "heim", "heis", "mif1", "msf1"].some((brand) => ascii(8, brand))) return "image/heic";
  return null;
}

/** A display- and header-safe file name (keeps letters, digits, spaces, dots, dashes, underscores). */
export function safeName(name: string) {
  const cleaned = name.normalize("NFKC").replace(/[^\p{L}\p{N} ._-]+/gu, "_").replace(/\s+/g, " ").trim().slice(-120);
  return cleaned.replace(/^\.+/, "") || "file";
}

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}
