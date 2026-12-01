"use client";

import { EMPTY_PROFILE, type CompanyProfile } from "../lib/company-profile";
import { DialogForm, TextAreaInput, TextInput } from "../kit/fields";
import { useMutate } from "../ui/feedback";

/** Settings › Company › Company details (owners): printed on every document PDF. Phase 11.5. */
export function CompanyDetailsForm({ initial }: { initial?: CompanyProfile }) {
  const mutate = useMutate();
  const p = initial ?? EMPTY_PROFILE;
  return (
    <DialogForm onSubmit={(v) => mutate({ action: "companyProfile", ...v }, { success: "Company details saved" })} submitLabel="Save company details">
      <TextAreaInput label="Address" name="address" maxLength={500} defaultValue={p.address} className="sm:col-span-2" />
      <TextInput label="Phone" name="phone" type="tel" maxLength={40} defaultValue={p.phone} />
      <TextInput label="Email" name="email" type="email" maxLength={254} defaultValue={p.email} />
      <TextInput label="NTN" name="ntn" maxLength={20} defaultValue={p.ntn} hint="National Tax Number" />
      <TextInput label="STRN" name="strn" maxLength={20} defaultValue={p.strn} hint="Sales Tax Registration Number" />
    </DialogForm>
  );
}
