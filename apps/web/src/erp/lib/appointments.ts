export const APPOINTMENT_STATUSES = ["Scheduled", "Completed", "Cancelled"] as const;

export type Appointment = {
  id: string;
  title: string;
  customer: string | null;
  lead: string | null;
  date: string;
  start_time: string;
  end_time: string;
  location: string;
  notes: string;
  status: typeof APPOINTMENT_STATUSES[number];
};
