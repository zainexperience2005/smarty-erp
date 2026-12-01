/** Company details printed on every document PDF (CLAUDE.md Phase 11.5). Owners edit them in Settings › Company. */
export type CompanyProfile = { address: string; phone: string; email: string; ntn: string; strn: string };

export const EMPTY_PROFILE: CompanyProfile = { address: "", phone: "", email: "", ntn: "", strn: "" };

const LIMITS: Record<keyof CompanyProfile, number> = { address: 500, phone: 40, email: 254, ntn: 20, strn: 20 };

/** Trims and checks the fields; returns an error message, or the clean profile. */
export function checkProfile(input: Record<string, unknown>): CompanyProfile | string {
  const out = { ...EMPTY_PROFILE };
  for (const key of Object.keys(LIMITS) as (keyof CompanyProfile)[]) {
    const value = typeof input[key] === "string" ? (input[key] as string).trim() : "";
    if (value.length > LIMITS[key]) return `Keep the ${key === "ntn" ? "NTN" : key === "strn" ? "STRN" : key} to ${LIMITS[key]} characters`;
    out[key] = value;
  }
  if (out.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(out.email)) return "Enter a valid company email address";
  if (out.phone && !/^[+()\d\s-]{5,40}$/.test(out.phone)) return "Enter a valid phone number";
  if (out.ntn && !/^[A-Z0-9-]+$/i.test(out.ntn)) return "Enter the NTN as letters, digits and dashes";
  if (out.strn && !/^[A-Z0-9-]+$/i.test(out.strn)) return "Enter the STRN as letters, digits and dashes";
  return out;
}

/** The lines printed under the company name. */
export function profileLines(p: CompanyProfile | undefined): string[] {
  if (!p) return [];
  return [
    ...p.address.split("\n").map((l) => l.trim()).filter(Boolean),
    [p.phone, p.email].filter(Boolean).join(" · "),
    [p.ntn && `NTN ${p.ntn}`, p.strn && `STRN ${p.strn}`].filter(Boolean).join(" · "),
  ].filter(Boolean);
}
