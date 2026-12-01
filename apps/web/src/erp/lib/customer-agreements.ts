export const AGREEMENT_TRANSITIONS: Readonly<Record<string, readonly string[]>> = {
  "Proposal:Draft": ["Sent"],
  "Proposal:Sent": ["Accepted", "Declined"],
  "Contract:Draft": ["Active", "Cancelled"],
  "Contract:Active": ["Completed", "Cancelled"],
};

export type Agreement = {
  id: string;
  kind: "Proposal" | "Contract";
  customer: string;
  proposal: string | null;
  title: string;
  scope: string;
  amount: number;
  status: string;
  start_date: string | null;
  end_date: string | null;
};
