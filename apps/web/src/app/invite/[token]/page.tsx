import type { Metadata } from "next";
import { Suspense } from "react";
import { InviteForm } from "./invite-form";

export const metadata: Metadata = { title: "Accept invitation · Smarty ERP", robots: { index: false, follow: false } };

type Props = { params: Promise<{ token: string }> };

export default function InvitePage({ params }: Props) {
  return (
    <div className="legacy-root">
      <Suspense>
        <WithToken params={params} />
      </Suspense>
    </div>
  );
}

async function WithToken({ params }: Props) {
  const { token } = await params;
  return <InviteForm token={token} />;
}
