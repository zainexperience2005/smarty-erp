"use client";

import { motion } from "framer-motion";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { authClient } from "@/lib/auth-client";
import { GoogleMark } from "@/app/login/google-mark";

type Info = { status: "pending" | "approved" | "expired" | "invalid"; code?: string };

/** Opened in the system browser by the desktop app: sign in with Google here, then approve. */
export function DesktopApprove({ id }: { id: string }) {
  const [going, setGoing] = useState(false);
  const session = authClient.useSession();
  const info = useQuery({
    queryKey: ["desktop-auth", id],
    queryFn: async (): Promise<Info> => (await fetch(`/api/auth/desktop/info?id=${encodeURIComponent(id)}`, { cache: "no-store" })).json(),
    retry: false,
  });
  const approve = useMutation({
    mutationFn: async () => {
      const res = await fetch("/api/auth/desktop/approve", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.message ?? "Could not approve. Start again in the app.");
    },
  });

  const here = `/desktop-auth/${id}`;
  const google = async () => {
    setGoing(true);
    const { error } = await authClient.signIn.social({ provider: "google", callbackURL: here, errorCallbackURL: "/login" });
    if (error) setGoing(false);
  };
  const switchAccount = async () => {
    await authClient.signOut();
    await google();
  };

  const status = info.data?.status;
  const user = session.data?.user;

  return (
    <div className="login-wrap">
      <motion.div className="login-brand" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.5 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/smarty-mark-512.png" alt="Smarty ERP" />
        <div className="login-copy">
          <h2>Smarty ERP for Mac</h2>
          <p>Google sign-in happens here in your browser. Once you approve, the desktop app signs in by itself.</p>
        </div>
      </motion.div>
      <div className="login-panel">
        <motion.div className="login-card" initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ type: "spring", stiffness: 200, damping: 22 }}>
          {info.isPending || session.isPending ? (
            <>
              <h1>Desktop sign-in</h1>
              <p className="sub">Checking request…</p>
            </>
          ) : approve.isSuccess || status === "approved" ? (
            <>
              <h1>You&apos;re signed in</h1>
              <p className="sub">Return to the Smarty ERP app — it will open your workspace in a moment. You can close this tab.</p>
            </>
          ) : status !== "pending" ? (
            <>
              <h1>Request expired</h1>
              <div className="login-form">
                <div className="login-error" role="alert">
                  This desktop sign-in request has expired or is not valid. Click “Sign in with Google” in the app again.
                </div>
              </div>
            </>
          ) : (
            <>
              <h1>Sign in to the desktop app</h1>
              <p className="sub">Check that this code matches the one shown in the Smarty ERP app.</p>
              <div className="desktop-code" aria-label="Confirmation code">
                {info.data?.code}
              </div>
              <div className="login-form">
                {approve.error && (
                  <div className="login-error" role="alert">
                    {(approve.error as Error).message}
                  </div>
                )}
                {user ? (
                  <>
                    <motion.button className="primary" type="button" onClick={() => approve.mutate()} disabled={approve.isPending} whileTap={{ scale: 0.98 }}>
                      {approve.isPending ? "Approving…" : `Approve as ${user.email}`}
                    </motion.button>
                    <button type="button" onClick={switchAccount} disabled={going}>
                      Use a different Google account
                    </button>
                  </>
                ) : (
                  <motion.button type="button" className="google-btn" onClick={google} disabled={going} whileTap={{ scale: 0.98 }}>
                    <GoogleMark />
                    {going ? "Redirecting to Google…" : "Sign in with Google"}
                  </motion.button>
                )}
                <p className="sub" style={{ fontSize: 12 }}>
                  Didn&apos;t start this from the Smarty ERP app? Close this page — don&apos;t approve it.
                </p>
              </div>
            </>
          )}
        </motion.div>
      </div>
    </div>
  );
}
