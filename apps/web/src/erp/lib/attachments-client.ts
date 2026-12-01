"use client";

import { MAX_ATTACHMENT_BYTES, type Attachment } from "./attachments";

/** Large phone photos are re-encoded as JPEG (longest side ≤ 2400 px) so they fit the 4 MB limit. */
async function shrink(file: File): Promise<File> {
  if (file.size <= MAX_ATTACHMENT_BYTES || !["image/jpeg", "image/png", "image/webp"].includes(file.type)) return file;
  const image = await createImageBitmap(file);
  try {
    for (const side of [2400, 1800, 1400]) {
      const scale = Math.min(1, side / Math.max(image.width, image.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.round(image.width * scale);
      canvas.height = Math.round(image.height * scale);
      canvas.getContext("2d")!.drawImage(image, 0, 0, canvas.width, canvas.height);
      for (const quality of [0.85, 0.7]) {
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", quality));
        if (blob && blob.size <= MAX_ATTACHMENT_BYTES) return new File([blob], file.name.replace(/\.[^.]+$/, "") + ".jpg", { type: "image/jpeg" });
      }
    }
  } finally {
    image.close();
  }
  return file;
}

/** Uploads one file (optionally straight onto a saved transaction) and returns its record. */
export async function uploadAttachment(file: File, document?: string): Promise<Attachment> {
  const ready = await shrink(file);
  if (ready.size > MAX_ATTACHMENT_BYTES) throw Error(`${file.name} is larger than 4 MB`);
  const form = new FormData();
  form.set("file", ready);
  if (document) form.set("document", document);
  const res = await fetch("/api/attachments", { method: "POST", body: form, credentials: "same-origin" });
  const body = await res.json().catch(() => ({ error: "Upload failed" }));
  if (!res.ok) throw Error(body.error ?? "Upload failed");
  return body.attachment as Attachment;
}

export async function deleteAttachment(id: string) {
  const res = await fetch(`/api/attachments/${encodeURIComponent(id)}`, { method: "DELETE", credentials: "same-origin" });
  if (!res.ok) throw Error((await res.json().catch(() => null))?.error ?? "Could not delete the file");
}

export const attachmentUrl = (id: string, download?: boolean) => `/api/attachments/${encodeURIComponent(id)}${download ? "?download=1" : ""}`;
