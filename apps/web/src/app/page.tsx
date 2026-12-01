import Link from "next/link";

/**
 * "/" is redirected to /app/homepage in next.config.ts (before rendering), so this page is only a
 * fallback. Old #/Page links keep their fragment through the redirect and are resolved by the shell.
 */
export default function Home() {
  return (
    <main className="flex min-h-dvh items-center justify-center p-6">
      <Link href="/app/homepage" className="font-medium text-brand-dark underline-offset-2 hover:underline">
        Open Smarty ERP
      </Link>
    </main>
  );
}
