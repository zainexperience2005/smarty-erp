import type { Metadata } from "next";
import { Suspense } from "react";
import { DesktopApprove } from "./desktop-approve";

export const metadata: Metadata = { title: "Desktop sign-in · Smarty ERP", robots: { index: false, follow: false } };

type Props = { params: Promise<{ id: string }> };

export default function DesktopAuthPage({ params }: Props) {
  return (
    <div className="legacy-root">
      <Suspense>
        <WithId params={params} />
      </Suspense>
    </div>
  );
}

async function WithId({ params }: Props) {
  const { id } = await params;
  return <DesktopApprove id={id} />;
}
