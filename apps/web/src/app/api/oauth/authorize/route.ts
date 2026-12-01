import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/server/auth";
import { checkAuthorize, consentToken, issueCode, OAuthError, type AuthorizeRequest } from "@/server/mcp/oauth";
import { origin } from "@/server/mcp/urls";

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function page(title: string, body: string, status = 200) {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)} · Smarty ERP</title>
<link rel="icon" href="/icon.png"><style>
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;font-family:-apple-system,Segoe UI,Helvetica,Arial,sans-serif;background:radial-gradient(circle at 20% 10%,#4f46e5 0,#312e81 40%,#0f0e1e 90%);color:#252436;padding:20px}
.card{background:#fff;border-radius:16px;max-width:440px;width:100%;padding:32px;box-shadow:0 30px 80px #0006}
.brand{display:flex;align-items:center;gap:10px;font-weight:700;font-size:18px;margin-bottom:20px}.brand img{width:36px;height:36px;border-radius:10px}
h1{font-size:21px;margin:0 0 8px}p{line-height:1.55;color:#4b4a5c;margin:0 0 12px;font-size:14px}ul{padding-left:18px;color:#4b4a5c;font-size:14px;line-height:1.6}
.row{display:flex;gap:10px;margin-top:22px}button{flex:1;border-radius:10px;padding:12px;font-size:14px;font-weight:600;cursor:pointer;border:1px solid #d8d7e0;background:#fff}
button.primary{background:#4f46e5;border-color:#4f46e5;color:#fff}.muted{font-size:12px;color:#6a6979}
</style></head><body><main class="card"><div class="brand"><img src="/brand/smarty-mark-256.png" alt="">Smarty ERP</div>${body}</main></body></html>`;
  return new NextResponse(html, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Frame-Options": "DENY" } });
}

const errorPage = (e: unknown) => {
  const msg = e instanceof OAuthError ? e.message : "Something went wrong. Please try again.";
  if (!(e instanceof OAuthError)) console.error("[oauth] authorize", e);
  return page("Cannot connect", `<h1>Cannot connect</h1><p>${esc(msg)}</p>`, 400);
};

function redirectWith(req: AuthorizeRequest, params: Record<string, string>, issuer: string) {
  const url = new URL(req.redirectUri);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  if (req.state) url.searchParams.set("state", req.state);
  // RFC 9207: tells the client which server issued the code (ChatGPT checks it).
  url.searchParams.set("iss", issuer);
  return NextResponse.redirect(url.toString(), 302);
}

/** Consent screen. Signed-out visitors go to the Smarty ERP sign-in first and come back here. */
export async function GET(req: NextRequest) {
  try {
    const { req: ar, client } = await checkAuthorize(req.nextUrl.searchParams);
    const user = await getSessionUser(req.headers);
    if (!user) {
      const next = req.nextUrl.pathname + req.nextUrl.search;
      return NextResponse.redirect(new URL(`/login?next=${encodeURIComponent(next)}`, req.nextUrl.origin));
    }
    const hidden = Object.entries({
      client_id: ar.clientId,
      redirect_uri: ar.redirectUri,
      code_challenge: ar.challenge,
      code_challenge_method: "S256",
      response_type: "code",
      state: ar.state,
      scope: ar.scope,
      resource: ar.resource,
      consent: consentToken(user.id, ar),
    })
      .map(([k, v]) => `<input type="hidden" name="${k}" value="${esc(v)}">`)
      .join("");
    return page(
      "Connect",
      `<h1>Allow ${esc(client.name)} to use Smarty ERP?</h1>
<p>Signed in as <strong>${esc(user.email)}</strong>.</p>
<ul><li>Read reports, transactions, contacts and other records of the companies you can open</li><li>Create, change and delete records with your permissions — your AI app asks you before each change</li></ul>
<form method="post">${hidden}<div class="row"><button type="submit" name="decision" value="deny">Cancel</button><button class="primary" type="submit" name="decision" value="allow">Allow</button></div></form>
<p class="muted" style="margin-top:16px">Everything it does is recorded in the audit log under your name. Not you? Sign out of Smarty ERP first.</p>`,
    );
  } catch (e) {
    return errorPage(e);
  }
}

export async function POST(req: NextRequest) {
  try {
    const originHeader = req.headers.get("origin");
    if (originHeader && originHeader !== req.nextUrl.origin) return page("Cannot connect", "<h1>Cannot connect</h1><p>Invalid request origin.</p>", 403);
    const form = new URLSearchParams(await req.text());
    const { req: ar } = await checkAuthorize(form);
    const user = await getSessionUser(req.headers);
    if (!user) return page("Signed out", "<h1>You are signed out</h1><p>Sign in to Smarty ERP and connect again.</p>", 401);
    if (form.get("consent") !== consentToken(user.id, ar)) return page("Cannot connect", "<h1>Cannot connect</h1><p>This approval form expired. Start connecting again.</p>", 403);
    if (form.get("decision") !== "allow") return redirectWith(ar, { error: "access_denied" }, origin(req));
    const code = await issueCode(user.id, ar);
    return redirectWith(ar, { code }, origin(req));
  } catch (e) {
    return errorPage(e);
  }
}
