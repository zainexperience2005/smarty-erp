import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/server/auth";
import { companiesFor } from "@/server/companies";
import { companiesOverview } from "@/server/company-overview";
import { toHttpError } from "@/server/erp/engine";

/** GET /api/companies/overview — combined figures for every company the user can open (CEO dashboard). */
export async function GET(req: NextRequest) {
  try {
    const user = await getSessionUser(req.headers);
    if (!user) return NextResponse.json({ error: "Sign in required" }, { status: 401 });
    const list = await companiesFor(user.id);
    return NextResponse.json(await companiesOverview(list), { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const e = toHttpError(error);
    return NextResponse.json({ error: e.error }, { status: e.status });
  }
}
