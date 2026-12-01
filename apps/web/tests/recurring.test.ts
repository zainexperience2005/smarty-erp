import { describe, expect, it } from "vitest";
import { describeSchedule, nextAfter, occurrence } from "@/erp/lib/recurring";

describe("recurring schedule dates", () => {
  it("steps days and weeks across month and year ends", () => {
    expect(occurrence("2026-12-30", "daily", 1, 3)).toBe("2027-01-02");
    expect(occurrence("2026-11-01", "weekly", 2, 2)).toBe("2026-11-29");
  });

  it("keeps the start day for months and years, clamped to the month's end", () => {
    expect([1, 2, 3].map((n) => occurrence("2027-01-31", "monthly", 1, n))).toEqual(["2027-02-28", "2027-03-31", "2027-04-30"]);
    expect(occurrence("2027-11-30", "monthly", 3, 1)).toBe("2028-02-29"); // quarterly, leap year
    expect(occurrence("2028-02-29", "yearly", 1, 1)).toBe("2029-02-28");
  });

  it("finds the next occurrence strictly after a date", () => {
    expect(nextAfter("2026-11-01", "weekly", 1, "2026-11-15")).toBe("2026-11-22");
    expect(nextAfter("2026-01-31", "monthly", 1, "2026-02-28")).toBe("2026-03-31");
    expect(nextAfter("2026-11-01", "monthly", 1, "2026-10-01")).toBe("2026-12-01");
  });

  it("describes schedules", () => {
    expect(describeSchedule({ mode: "scheduled", interval: "monthly", every: 1 })).toBe("Every month");
    expect(describeSchedule({ mode: "reminder", interval: "weekly", every: 2 })).toBe("Every 2 weeks");
    expect(describeSchedule({ mode: "unscheduled", interval: "monthly", every: 1 })).toBe("Unscheduled");
  });
});
