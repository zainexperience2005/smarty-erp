import "server-only";
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

export const AGENT_KEY_PROVIDERS = ["openai", "anthropic"] as const;
export type AgentKeyProvider = (typeof AGENT_KEY_PROVIDERS)[number];

type CredentialBinding = AgentKeyProvider | `workspace:${string}` | `workspace-state:${string}`;

const VERSION = "v1";
const IV_BYTES = 12;
const TAG_BYTES = 16;
const MAX_KEY_BYTES = 4096;

function encryptionKey() {
  const encoded = process.env.AGENT_KEYS_ENCRYPTION_KEY;
  if (!encoded || !/^[A-Za-z0-9+/]{43}=$/.test(encoded)) {
    throw new Error("AGENT_KEYS_ENCRYPTION_KEY must contain 32 base64-encoded bytes");
  }
  const key = Buffer.from(encoded, "base64");
  if (key.length !== 32 || key.toString("base64") !== encoded) {
    throw new Error("AGENT_KEYS_ENCRYPTION_KEY must contain 32 base64-encoded bytes");
  }
  return key;
}

function associatedData(provider: CredentialBinding) {
  return Buffer.from(`crossy-agent-credentials:${VERSION}:${provider}`, "utf8");
}

export function encryptAgentCredential(provider: CredentialBinding, apiKey: string) {
  if (!apiKey || Buffer.byteLength(apiKey, "utf8") > MAX_KEY_BYTES) {
    throw new Error("Invalid provider API key length");
  }
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(associatedData(provider));
  const encrypted = Buffer.concat([cipher.update(apiKey, "utf8"), cipher.final()]);
  return [VERSION, iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), encrypted.toString("base64url")].join(".");
}

export function decryptAgentCredential(provider: CredentialBinding, stored: string): string {
  const [version, ivText, tagText, payload, ...rest] = stored.split(".");
  if (version !== VERSION || rest.length || !ivText || !tagText || !payload ||
      !/^[\w-]{16}$/.test(ivText) || !/^[\w-]{22}$/.test(tagText) ||
      !/^[\w-]{2,5462}$/.test(payload)) {
    throw new Error("Invalid encrypted provider credential");
  }
  const iv = Buffer.from(ivText, "base64url");
  const tag = Buffer.from(tagText, "base64url");
  const encrypted = Buffer.from(payload, "base64url");
  if (tag.toString("base64url") !== tagText || encrypted.toString("base64url") !== payload) {
    throw new Error("Invalid encrypted provider credential");
  }
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), iv, { authTagLength: TAG_BYTES });
  decipher.setAAD(associatedData(provider));
  decipher.setAuthTag(tag);
  try {
    return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
  } catch {
    throw new Error("Provider credential could not be decrypted");
  }
}
