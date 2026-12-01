import "server-only";
import nodemailer, { type Transporter } from "nodemailer";

const globalForMail = globalThis as unknown as { __crossyMail?: Transporter };

function transport(): Transporter {
  const { SMTP_HOST, SMTP_PORT, SMTP_USER, SMTP_PASS } = process.env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) throw new Error("Email is not configured (SMTP_HOST / SMTP_USER / SMTP_PASS)");
  if (!globalForMail.__crossyMail) {
    const port = Number(SMTP_PORT || 465);
    globalForMail.__crossyMail = nodemailer.createTransport({
      host: SMTP_HOST,
      port,
      secure: port === 465,
      // Google shows app passwords in groups of four; the spaces are not part of it.
      auth: { user: SMTP_USER, pass: SMTP_PASS.replace(/\s/g, "") },
    });
  }
  return globalForMail.__crossyMail;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export type InviteMail = { to: string; role: "owner" | "member"; link: string; code: string; inviter: string; expires: Date };

export async function sendInviteEmail(m: InviteMail): Promise<void> {
  const role = m.role === "owner" ? "Owner" : "Member";
  const until = m.expires.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Karachi" }) + " PKT";
  const text = [
    `${m.inviter} invited you to Smarty ERP as ${role}.`,
    "",
    `1. Open this link: ${m.link}`,
    `2. Enter this code: ${m.code}`,
    "3. Sign in with your Google account.",
    "",
    `The invitation expires on ${until}. If you weren't expecting it, ignore this email.`,
  ].join("\n");
  const html = `<!doctype html><html><body style="margin:0;background:#f4f5f7;font-family:-apple-system,Segoe UI,Arial,sans-serif;color:#1f2933">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border:1px solid #e1e5ea;border-radius:12px">
<tr><td style="padding:28px 32px 8px"><div style="font-size:13px;letter-spacing:.6px;color:#6b7785;text-transform:uppercase">Smarty ERP</div>
<h1 style="font-size:22px;margin:10px 0 6px">You're invited</h1>
<p style="font-size:15px;line-height:1.55;margin:0 0 6px">${esc(m.inviter)} invited you to join as <strong>${role}</strong>.</p></td></tr>
<tr><td style="padding:16px 32px"><div style="font-size:13px;color:#6b7785;margin-bottom:8px">Your invitation code</div>
<div style="font-size:32px;font-weight:700;letter-spacing:10px;font-family:SFMono-Regular,Menlo,Consolas,monospace;background:#f4f5f7;border-radius:8px;padding:14px 18px;text-align:center">${esc(m.code)}</div></td></tr>
<tr><td style="padding:8px 32px 4px" align="center"><a href="${esc(m.link)}" style="display:inline-block;background:#4f46e5;color:#ffffff;text-decoration:none;font-weight:700;padding:13px 26px;border-radius:8px;font-size:15px">Accept invitation</a></td></tr>
<tr><td style="padding:16px 32px 28px;font-size:13px;line-height:1.6;color:#6b7785">Open the link, enter the code, then sign in with your Google account.<br>
This invitation expires on ${esc(until)}. If you weren't expecting it, you can ignore this email.<br><br>
Link not working? Paste this into your browser:<br><span style="word-break:break-all;color:#1f2933">${esc(m.link)}</span></td></tr>
</table></td></tr></table></body></html>`;
  await transport().sendMail({
    from: process.env.MAIL_FROM || process.env.SMTP_USER,
    to: m.to,
    subject: `${m.inviter} invited you to Smarty ERP`,
    text,
    html,
  });
}

/** Human-readable reason for a failed send, without leaking credentials. */
export function mailError(e: unknown): string {
  const err = e as { responseCode?: number; code?: string; message?: string };
  if (err?.responseCode === 535 || err?.code === "EAUTH") return "Gmail rejected the sender login (SMTP_USER / SMTP_PASS app password)";
  if (err?.code === "ECONNECTION" || err?.code === "ETIMEDOUT" || err?.code === "ESOCKET") return "Could not reach the email server";
  return err?.message?.split("\n")[0]?.slice(0, 160) || "Email could not be sent";
}

export async function sendInvoiceEmail(m: { to: string; number: string; company: string; message?: string; filename: string; pdf: Buffer }) {
  await transport().sendMail({
    from: process.env.MAIL_FROM || process.env.SMTP_USER,
    to: m.to,
    subject: `Invoice ${m.number} from ${m.company}`,
    text: [m.message, `Please find invoice ${m.number} attached.`, m.company].filter(Boolean).join("\n\n"),
    attachments: [{ filename: m.filename, content: m.pdf, contentType: "application/pdf" }],
  });
}

/** Smarty AI budget alert (CLAUDE.md §7.7). */
export async function sendAgentBudgetEmail(m: { to: string; scope: string; percent: number; spent: string; budget: string; month: string; hardStop: boolean; link: string }) {
  const after = m.percent >= 100 ? (m.hardStop ? "The agent is now stopped until next month or until an owner raises the budget." : "The agent keeps working (warn-only mode).") : "";
  await transport().sendMail({
    from: process.env.MAIL_FROM || process.env.SMTP_USER,
    to: m.to,
    subject: `Smarty AI ${m.scope} budget: ${m.percent}% used`,
    text: [`The Smarty AI Agent has used ${m.percent}% of the ${m.scope} budget for ${m.month}: ${m.spent} of ${m.budget}.`, after, `Agent settings: ${m.link}`].filter(Boolean).join("\n"),
  });
}

/** Smarty AI guardrail alert to an owner (CLAUDE.md §7.6). The excerpt is already trimmed by the caller. */
export async function sendAgentIncidentEmail(m: { to: string; user: string; when: string; category: string; severity: string; action: "blocked" | "warned"; excerpt: string; link: string }) {
  await transport().sendMail({
    from: process.env.MAIL_FROM || process.env.SMTP_USER,
    to: m.to,
    subject: `Smarty AI ${m.action === "blocked" ? "blocked" : "flagged"} a request (${m.category})`,
    text: [
      `The Smarty AI Agent ${m.action === "blocked" ? "blocked" : "flagged"} a request.`,
      `User: ${m.user}`,
      `When: ${m.when}`,
      `Category: ${m.category} (${m.severity})`,
      `Excerpt: ${m.excerpt}`,
      `Review it in Smarty ERP: ${m.link}`,
    ].join("\n"),
  });
}

const simpleHtml = (title: string, lines: string[], link?: { href: string; label: string }) => `<!doctype html><html><body style="margin:0;background:#f4f5f7;font-family:-apple-system,Segoe UI,Arial,sans-serif;color:#1f2933">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="padding:32px 12px"><tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px;background:#ffffff;border:1px solid #e1e5ea;border-radius:12px">
<tr><td style="padding:28px 32px 8px"><div style="font-size:13px;letter-spacing:.6px;color:#6b7785;text-transform:uppercase">Smarty ERP</div>
<h1 style="font-size:22px;margin:10px 0 6px">${esc(title)}</h1>
${lines.map((l) => `<p style="font-size:15px;line-height:1.55;margin:0 0 8px">${esc(l)}</p>`).join("")}</td></tr>
${link ? `<tr><td style="padding:12px 32px 28px"><a href="${esc(link.href)}" style="display:inline-block;background:#4f46e5;color:#ffffff;text-decoration:none;font-weight:700;padding:12px 24px;border-radius:8px;font-size:15px">${esc(link.label)}</a></td></tr>` : ""}
</table></td></tr></table></body></html>`;

/** Someone who has not been added tried to sign in: tell the CEO / owner. */
export async function sendAccessRequestEmail(m: { to: string[]; email: string; name?: string; when: string; link: string }) {
  if (!m.to.length) return;
  const who = m.name ? `${m.name} (${m.email})` : m.email;
  const lines = [`${who} tried to sign in to Smarty ERP on ${m.when}, but has not been added.`, "If they should have access, add them in Users › Add a person and choose their companies and role."];
  await transport().sendMail({
    from: process.env.MAIL_FROM || process.env.SMTP_USER,
    to: m.to.join(", "),
    subject: `Sign-in attempt to Smarty ERP: ${m.email}`,
    text: lines.join("\n\n") + `\n\n${m.link}`,
    html: simpleHtml("Someone asked for access", lines, { href: m.link, label: "Review in Users" }),
  });
}

/** A user was added: tell them how to sign in. */
export async function sendAddedEmail(m: { to: string; inviter: string; role: string; companies: string; link: string }) {
  const lines = [`${m.inviter} added you to Smarty ERP as ${m.role} (${m.companies}).`, "Sign in with Google using this email address."];
  await transport().sendMail({
    from: process.env.MAIL_FROM || process.env.SMTP_USER,
    to: m.to,
    subject: `${m.inviter} added you to Smarty ERP`,
    text: lines.join("\n\n") + `\n\n${m.link}`,
    html: simpleHtml("You've been added", lines, { href: m.link, label: "Sign in" }),
  });
}
