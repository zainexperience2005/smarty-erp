import type { Metadata } from "next";
import { Suspense } from "react";
import { LoginForm } from "./login-form";

export const metadata: Metadata = { title: "Sign in · Smarty ERP" };

type Props = { searchParams: Promise<{ error?: string | string[]; next?: string | string[] }> };

/** The form is static; only the `?error=` from a refused Google sign-in is read per request. */
export default function LoginPage({ searchParams }: Props) {
  return (
    <div className="legacy-root">
      <Suspense fallback={<LoginForm />}>
        <LoginWithError searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

async function LoginWithError({ searchParams }: Props) {
  const { error, next } = await searchParams;
  const n = Array.isArray(next) ? next[0] : next;
  // Only same-site paths (e.g. the MCP connector's consent page) are followed after sign-in.
  const safeNext = n && n.startsWith("/") && !n.startsWith("//") ? n : undefined;
  return <LoginForm errorCode={Array.isArray(error) ? error[0] : (error ?? null)} next={safeNext} />;
}
