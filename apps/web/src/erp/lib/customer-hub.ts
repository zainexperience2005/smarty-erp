export const LEAD_STATUSES = ["New", "Contacted", "Qualified", "Lost"] as const;
export const OPPORTUNITY_STAGES = ["Discovery", "Qualified", "Proposal", "Negotiation", "Won", "Lost"] as const;

export type Lead = {
  id: string;
  name: string;
  email: string;
  notes: string;
  status: typeof LEAD_STATUSES[number];
  customer: string | null;
};

export type Opportunity = {
  id: string;
  title: string;
  lead: string | null;
  customer: string | null;
  stage: typeof OPPORTUNITY_STAGES[number];
  amount: number;
  close_date: string | null;
  notes: string;
};

export const isOpenOpportunity = (opportunity: Opportunity) => opportunity.stage !== "Won" && opportunity.stage !== "Lost";
