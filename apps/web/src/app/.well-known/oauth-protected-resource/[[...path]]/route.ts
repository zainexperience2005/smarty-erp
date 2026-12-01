import { NextResponse, type NextRequest } from "next/server";
import { cors, origin, resourceMetadata } from "@/server/mcp/urls";

/** RFC 9728 protected resource metadata for the MCP connector (/api/mcp). */
export function GET(req: NextRequest) {
  return NextResponse.json(resourceMetadata(origin(req)), { headers: cors });
}
export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: cors });
}
