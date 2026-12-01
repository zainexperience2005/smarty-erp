import { NextResponse, type NextRequest } from "next/server";
import { getSessionCookie } from "better-auth/cookies";

/**
 * Optimistic auth gate: no session cookie → go to /login. The API re-validates the
 * session on every request, so this only decides where the browser lands.
 */
export function proxy(request: NextRequest) {
  const hasSession = !!getSessionCookie(request, { cookiePrefix: "crossy-erp" });
  const { pathname } = request.nextUrl;
  // Invitation links and desktop sign-in approval pages handle signed-out visitors themselves.
  if (pathname.startsWith("/invite/") || pathname.startsWith("/desktop-auth/")) return NextResponse.next();
  if (pathname === "/login") {
    return hasSession ? NextResponse.redirect(new URL("/", request.url)) : NextResponse.next();
  }
  if (!hasSession) return NextResponse.redirect(new URL("/login", request.url));
  return NextResponse.next();
}

export const config = {
  // .well-known: OAuth metadata for the MCP connector must be public.
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico|brand/|icon|apple-icon|manifest|\\.well-known).*)"],
};
