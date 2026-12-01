import { NextResponse, type NextRequest } from "next/server";
import { authServerMetadata, cors, origin } from "@/server/mcp/urls";

/** RFC 8414 authorization server metadata for MCP clients. */
export function GET(req: NextRequest) {
  return NextResponse.json(authServerMetadata(origin(req)), { headers: cors });
}
export function OPTIONS() {
  return new NextResponse(null, { status: 204, headers: cors });
}
