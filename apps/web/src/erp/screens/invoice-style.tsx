"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { DEFAULT_INVOICE_STYLE, INVOICE_LOGO_LIMIT, type InvoiceStyle } from "../lib/invoice-style";
import { SelectInput, TextInput } from "../kit/fields";
import { useMutate, useUI } from "../ui/feedback";

async function prepareLogo(file: File) {
  if (!["image/png", "image/jpeg"].includes(file.type) || file.size > 5 * 1024 * 1024)
    throw Error("Choose a PNG or JPEG image up to 5 MB");
  const image = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 360 / image.width, 120 / image.height);
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw Error("Could not read the logo");
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const encoded = canvas.toDataURL("image/png");
    if ((encoded.length - 22) * 3 / 4 > INVOICE_LOGO_LIMIT) throw Error("Choose a simpler logo image");
    return encoded;
  } finally {
    image.close();
  }
}

export function InvoiceStyleForm({ initial = DEFAULT_INVOICE_STYLE }: { initial?: InvoiceStyle }) {
  const mutate = useMutate();
  const { toast } = useUI();
  const [style, setStyle] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [reading, setReading] = useState(false);
  return (
    <form className="flex flex-col gap-4" onSubmit={async (event) => {
      event.preventDefault();
      if (busy || reading) return;
      setBusy(true);
      try {
        await mutate({ action: "invoiceStyle", ...style }, { keepOpen: true, success: "Invoice style saved" });
      } finally {
        setBusy(false);
      }
    }}>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextInput label="Accent colour" type="color" value={style.accent} onChange={(e) => setStyle((current) => ({ ...current, accent: e.target.value }))} />
        <SelectInput label="Show logo" value={style.showLogo ? "yes" : "no"} options={[["yes", "Yes"], ["no", "No"]]} onChange={(e) => setStyle((current) => ({ ...current, showLogo: e.target.value === "yes" }))} />
        <TextInput label="Custom logo" type="file" accept="image/png,image/jpeg" disabled={reading} onChange={async (event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          setReading(true);
          try {
            const logo = await prepareLogo(file);
            setStyle((current) => ({ ...current, logo, showLogo: true }));
          } catch (e) {
            toast((e as Error).message, "error");
          } finally {
            setReading(false);
          }
        }} />
        {style.logo && <Button type="button" variant="outline" className="self-end justify-self-start" onClick={() => setStyle((current) => ({ ...current, logo: undefined }))}>Use Crossy logo</Button>}
      </div>
      <div className="w-full max-w-sm rounded-lg border bg-white p-3 text-slate-900" aria-label="Invoice style preview">
        <div className="mb-3 h-1 rounded" style={{ backgroundColor: style.accent }} />
        <div className="flex items-center justify-between gap-3">
          {style.showLogo && (
            /* The custom logo is a locally uploaded data URL. */
            // eslint-disable-next-line @next/next/no-img-element
            <img alt="Company logo" src={style.logo || "/brand/smarty-mark-256.png"} className="h-10 max-w-36 object-contain" />
          )}
          <span className="ml-auto font-semibold">Invoice</span>
        </div>
      </div>
      <Button className="self-start" disabled={busy || reading}>Save invoice style</Button>
    </form>
  );
}
