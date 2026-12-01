import "server-only";
import type OpenAI from "openai";
import { MAX_ATTACHMENT_BYTES, sniffType, type Attachment } from "../../erp/lib/attachments";
import { ValidationError } from "../erp/engine";
import { getObjectBytes } from "../storage";
import { containsSecret, moderationIncident } from "./guardrails";
import { screenPdfPages } from "./pdf-screening";

type Flag = "attachment-secret" | "attachment-moderation";
type Incident = ReturnType<typeof moderationIncident>;

export async function readScreenedAttachment(
  file: Attachment,
  signal: AbortSignal,
  moderate: (input: OpenAI.ModerationCreateParams["input"]) => Promise<OpenAI.Moderation | undefined>,
  block: (flag: Flag, issue: Incident) => Promise<void>,
) {
  signal.throwIfAborted();
  if (file.size > MAX_ATTACHMENT_BYTES) throw new ValidationError("Attachment exceeds the size limit");
  const bytes = await getObjectBytes(file.key);
  if (bytes.byteLength > MAX_ATTACHMENT_BYTES || sniffType(bytes) !== file.content_type)
    throw new ValidationError("Attachment type or size could not be verified");
  const checkPage = async (image: Uint8Array, mediaType: string, text = "") => {
    if (containsSecret(text)) {
      await block("attachment-secret", { category: "data-exfiltration", severity: "high" });
      throw new ValidationError("The attachment was blocked by Agent screening.");
    }
    const url = `data:${mediaType};base64,${Buffer.from(image).toString("base64")}`;
    const input: OpenAI.ModerationCreateParams["input"] = [{ type: "image_url", image_url: { url } }];
    if (text) input.push({ type: "text", text });
    const flagged = await moderate(input);
    if (!flagged) return;
    await block("attachment-moderation", moderationIncident(Object.fromEntries(Object.entries(flagged.categories))));
    throw new ValidationError("The attachment was blocked by Agent screening.");
  };
  if (file.content_type === "application/pdf") await screenPdfPages(bytes, ({ image, text }) => checkPage(image, "image/png", text), signal);
  else await checkPage(bytes, file.content_type);
  return bytes;
}
