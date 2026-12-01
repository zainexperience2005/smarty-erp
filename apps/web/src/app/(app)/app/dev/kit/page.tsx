import { notFound } from "next/navigation";
import { KitDemo } from "@/erp/kit/kit-demo";

/** Phase 0.4 check page: one list built only from the page kit. Development only. */
export default function KitDemoPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <KitDemo />;
}
