import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/server/auth";
import { getPool } from "@/server/db";
import { isOwner, requireMember } from "@/server/erp/engine";
import { readSettings } from "@/server/agent/settings";
import { workspaceFolderStatus } from "@/server/agent/workspace-tools";

const json = (data: object, status = 200) => NextResponse.json(data, { status, headers: { "Cache-Control": "no-store" } });

async function folder(req: NextRequest, create: boolean) {
  const user = await getSessionUser(req.headers);
  if (!user) return json({ error: "Sign in required" }, 401);
  if (create && req.headers.get("origin") !== req.nextUrl.origin) return json({ error: "Invalid request origin" }, 403);
  const company = await requireMember();
  const settings = await readSettings(getPool());
  const allowed = isOwner(company, user.id) || settings.access === "members" || (settings.access === "chosen" && settings.chosenUsers.includes(user.id));
  if (!settings.enabled || !settings.toolGroups.workspace || !settings.workspaceTools.drive || !allowed) {
    return json({ status: "unavailable" });
  }
  try {
    const result = await workspaceFolderStatus(user.id, create, AbortSignal.any([req.signal, AbortSignal.timeout(15_000)]));
    if (create && result.status !== "exists") return json({ error: "Reconnect Google Workspace to grant permission to create the folder." }, 403);
    return json(result);
  } catch {
    return json({ error: create ? "Could not create the folder in Google Drive. Try again." : "Could not check for the folder in Google Drive." }, 502);
  }
}

export const GET = (req: NextRequest) => folder(req, false);
export const POST = (req: NextRequest) => folder(req, true);
