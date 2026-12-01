import type { UIMessage } from "ai";

/**
 * Approval continuation (Phase 10.5). The browser sends back the last assistant message after the
 * user answers an approval card. The server keeps its own stored copy and takes only the decision
 * (approved / denied + optional reason) for approval requests that are still open. Tool inputs,
 * signatures and everything else come from the stored message, so a browser cannot change what
 * runs. The AI SDK then verifies the HMAC signature (TOOL_APPROVAL_SECRET) before executing.
 */
type Part = Record<string, unknown> & { type: string; toolCallId?: string; state?: string; approval?: Record<string, unknown> };

export type ApprovalMerge = { message: UIMessage; approved: number; denied: number };

export function applyApprovalDecisions(stored: UIMessage, incoming: { parts?: unknown }): ApprovalMerge | null {
  const sent = Array.isArray(incoming.parts) ? (incoming.parts as Part[]) : [];
  let approved = 0;
  let denied = 0;
  const parts = (stored.parts as Part[]).map((part) => {
    if (part.state !== "approval-requested" || !part.approval || part.approval.isAutomatic) return part;
    const answer = sent.find(
      (p) => p && p.type === part.type && p.toolCallId === part.toolCallId && p.approval && p.approval.id === part.approval!.id && typeof p.approval.approved === "boolean",
    );
    if (!answer) return part;
    const ok = answer.approval!.approved === true;
    if (ok) approved++;
    else denied++;
    const reason = typeof answer.approval!.reason === "string" ? answer.approval!.reason.slice(0, 500) : undefined;
    return { ...part, state: "approval-responded", approval: { ...part.approval, approved: ok, ...(reason ? { reason } : {}) } };
  });
  if (approved + denied === 0 || approved + denied !== openApprovals(stored)) return null;
  return { message: { ...stored, parts: parts as UIMessage["parts"] }, approved, denied };
}

/** Approval requests a message is still waiting on (shown as cards in the chat). */
export const openApprovals = (m: UIMessage | undefined) =>
  ((m?.parts ?? []) as Part[]).filter((p) => p.state === "approval-requested" && !p.approval?.isAutomatic).length;
