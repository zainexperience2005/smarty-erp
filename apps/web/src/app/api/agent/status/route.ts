import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/server/auth";
import { getPool } from "@/server/db";
import { readSettings } from "@/server/agent/settings";
import { choosableModels } from "@/server/agent/model-choice";
import { isOwner, requireMember } from "@/server/erp/engine";

/**
 * Whether the Smarty AI Agent is switched on and open to this user. The top-bar panel uses it to
 * choose between the agent and the earlier assistant until owners can manage the agent (10.8).
 */
export async function GET(req: NextRequest) {
  const user = await getSessionUser(req.headers);
  if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
  try {
    const [settings, company] = await Promise.all([readSettings(getPool()), requireMember()]);
    const allowed = isOwner(company, user.id) || settings.access === "members" || (settings.access === "chosen" && settings.chosenUsers.includes(user.id));
    // The chat's model picker: only models this server can actually run.
    const models = settings.enabled && allowed ? await choosableModels(getPool(), settings) : [];
    return NextResponse.json({ enabled: settings.enabled, allowed, pageContext: settings.pageContext, models }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ enabled: false, allowed: false, pageContext: false, models: [] }, { headers: { "Cache-Control": "no-store" } });
  }
}
