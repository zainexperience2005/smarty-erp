import "server-only";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

/**
 * Neon Object Storage (S3-compatible, path-style) for receipts and attachments.
 *
 * Configured explicitly rather than from the AWS default chain: on Vercel the AWS_* names are
 * reserved for the platform's own credentials, so production uses STORAGE_*; locally the AWS_*
 * names written by `neon env pull` also work.
 */
const env = (name: string) => process.env[`STORAGE_${name}`] || process.env[`AWS_${name}`] || "";

export function storageConfig() {
  const endpoint = process.env.STORAGE_ENDPOINT || process.env.AWS_ENDPOINT_URL_S3 || "";
  const accessKeyId = env("ACCESS_KEY_ID");
  const secretAccessKey = env("SECRET_ACCESS_KEY");
  const region = env("REGION") || "us-east-2";
  const bucket = process.env.STORAGE_BUCKET || "crossy-bucket";
  return { endpoint, accessKeyId, secretAccessKey, region, bucket, configured: !!(endpoint && accessKeyId && secretAccessKey) };
}

let client: S3Client | undefined;
function s3() {
  const c = storageConfig();
  if (!c.configured) throw Object.assign(new Error("File storage is not configured. Ask the owner to add the storage keys."), { status: 503 });
  client ??= new S3Client({
    forcePathStyle: true, // required by Neon Object Storage
    endpoint: c.endpoint,
    region: c.region,
    credentials: { accessKeyId: c.accessKeyId, secretAccessKey: c.secretAccessKey },
  });
  return { client, bucket: c.bucket };
}

export async function putObject(key: string, body: Uint8Array, contentType: string) {
  const { client, bucket } = s3();
  await client.send(new PutObjectCommand({ Bucket: bucket, Key: key, Body: body, ContentType: contentType, CacheControl: "private, max-age=0, no-store" }));
}

/** The stored bytes of an object (attachments are capped at 4 MB, so this stays small). */
export async function getObjectBytes(key: string): Promise<Uint8Array> {
  const { client, bucket } = s3();
  const res = await client.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
  if (!res.Body) throw new Error("Stored file is empty");
  return res.Body.transformToByteArray();
}

export async function deleteObject(key: string) {
  const { client, bucket } = s3();
  await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
}

/** A short-lived signed link; the stored (verified) type and file name are forced on the response. */
export async function signedUrl(key: string, opts: { contentType: string; name: string; download?: boolean; expiresIn?: number }) {
  const { client, bucket } = s3();
  const disposition = `${opts.download ? "attachment" : "inline"}; filename*=UTF-8''${encodeURIComponent(opts.name)}`;
  return getSignedUrl(
    client,
    new GetObjectCommand({ Bucket: bucket, Key: key, ResponseContentType: opts.contentType, ResponseContentDisposition: disposition, ResponseCacheControl: "private, no-store" }),
    { expiresIn: opts.expiresIn ?? 300 },
  );
}
