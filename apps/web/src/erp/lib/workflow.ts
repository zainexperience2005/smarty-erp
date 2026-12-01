"use client";

import { useErp } from "./api";
import { POSTABLE } from "./format";

/** True when the Draft → Submit → Approve → Post workflow is switched on (off by default). */
export function useApprovals() {
  const { S } = useErp();
  return S?.config.approvals === true;
}

/** What saving a document does, for button labels and confirmations (approvals off). */
export const savedMessage = (type: string) =>
  POSTABLE.includes(type) ? "Saved and posted to the ledger" : "Saved and approved — ready for the next step";
export const saveLabel = (type: string, name: string) => (POSTABLE.includes(type) ? `Save & post ${name}` : `Save ${name}`);
