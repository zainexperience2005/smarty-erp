/**
 * Drafts prepared by Smarty Assistant. The server only validates them; the browser keeps one in
 * sessionStorage and opens the normal form with ?draft=<id>, which pre-fills it. Saving stays a human
 * action in the form, under the usual approvals rules.
 */
export type AssistantDraft =
  | { kind: "expense"; fields: { date: string; payee: string; account: string; bank: string; amount: string; currency: string; description: string; memo: string; game: string }; summary: string }
  | { kind: "journal"; fields: { date: string; description: string; memo: string; lines: { account: string; debit: string; credit: string; memo: string }[] }; summary: string };

const KEY = "crossy-assistant-draft:";

export function saveDraft(draft: AssistantDraft): string | undefined {
  try {
    const id = crypto.randomUUID();
    sessionStorage.setItem(KEY + id, JSON.stringify(draft));
    return id;
  } catch {
    return;
  }
}

/** Reads a draft of the expected kind so refreshing the review form preserves it. */
export function readDraft<K extends AssistantDraft["kind"]>(id: string | null, kind: K): Extract<AssistantDraft, { kind: K }> | undefined {
  if (!id || !/^[a-f0-9-]{36}$/.test(id)) return;
  try {
    const raw = sessionStorage.getItem(KEY + id);
    if (!raw) return;
    const draft = JSON.parse(raw) as AssistantDraft;
    return draft.kind === kind ? (draft as Extract<AssistantDraft, { kind: K }>) : undefined;
  } catch {
    return;
  }
}
