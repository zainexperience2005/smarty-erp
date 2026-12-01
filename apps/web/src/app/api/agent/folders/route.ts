import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/server/auth";
import { createFolder, folderName, listFolders } from "@/server/agent/threads";

const headers = { "Cache-Control": "no-store" };
const json = (body: unknown, status = 200) => NextResponse.json(body, { status, headers });

/** The signed-in user's conversation folders, A–Z. */
export async function GET(req: NextRequest) {
  const user = await getSessionUser(req.headers);
  if (!user) return json({ error: "Sign in required" }, 401);
  return json({ folders: await listFolders(user.id) });
}

/** New folder: {name}. */
export async function POST(req: NextRequest) {
  const origin = req.headers.get("origin");
  if (origin && origin !== req.nextUrl.origin) return json({ error: "Invalid request origin" }, 403);
  const user = await getSessionUser(req.headers);
  if (!user) return json({ error: "Sign in required" }, 401);
  const name = folderName(((await req.json().catch(() => null)) as { name?: unknown } | null)?.name);
  if (typeof name !== "string") return json(name, 400);
  const folder = await createFolder(user.id, name);
  return "error" in folder ? json(folder, 409) : json({ folder }, 201);
}
