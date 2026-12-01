"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { REGEXP_ONLY_DIGITS } from "input-otp";
import { InputOTP, InputOTPGroup, InputOTPSeparator, InputOTPSlot } from "@/components/ui/input-otp";
import { authClient } from "@/lib/auth-client";
import { GoogleMark } from "@/app/login/google-mark";

type Info = { ok: true; email: string; role: "owner" | "member"; expires: string; inviter: string } | { ok: false; error: string; accepted?: boolean };

async function post(token: string, code: string) {
  const res = await fetch("/api/invite", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token, code }) });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(body.error ?? "Could not verify the code"), { status: res.status });
  return body as { email: string };
}

const slot = "size-12 text-lg font-semibold bg-white";

export function InviteForm({ token }: { token: string }) {
  const [code, setCode] = useState("");
  const [going, setGoing] = useState(false);
  const info = useQuery({
    queryKey: ["invite", token],
    queryFn: async (): Promise<Info> => (await fetch(`/api/invite?token=${encodeURIComponent(token)}`, { cache: "no-store" })).json(),
    retry: false,
  });
  const verify = useMutation({ mutationFn: (c: string) => post(token, c), onError: () => setCode("") });

  const google = async () => {
    setGoing(true);
    const { error } = await authClient.signIn.social({ provider: "google", callbackURL: "/", errorCallbackURL: "/login" });
    if (error) setGoing(false);
  };

  const data = info.data;
  const done = verify.isSuccess;
  const closed = verify.error && (verify.error as { status?: number }).status === 410;

  return (
    <div className="login-wrap">
      <motion.div className="login-brand" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.5 }}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/brand/smarty-mark-512.png" alt="Smarty ERP" />
        <div className="login-copy">
          <h2>Smarty ERP</h2>
          <p>Enter the 6-digit code from your invitation email, then sign in with your Google account.</p>
        </div>
      </motion.div>
      <div className="login-panel">
        <motion.div className="login-card" initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ type: "spring", stiffness: 200, damping: 22 }}>
          {info.isPending ? (
            <>
              <h1>Checking invitation…</h1>
              <p className="sub">One moment.</p>
            </>
          ) : !data || !data.ok ? (
            <>
              <h1>Invitation unavailable</h1>
              <div className="login-form">
                <div className="login-error" role="alert">
                  {data && !data.ok ? data.error : "Could not load this invitation. Check your connection and try again."}
                </div>
                {data && !data.ok && data.accepted && (
                  <a className="google-btn" href="/login">
                    Go to sign in
                  </a>
                )}
              </div>
            </>
          ) : done ? (
            <>
              <h1>Code accepted</h1>
              <p className="sub">
                Your access is ready. Sign in with <strong>{data.email}</strong> to finish.
              </p>
              <div className="login-form">
                <motion.button type="button" className="google-btn" onClick={google} disabled={going} whileTap={{ scale: 0.98 }}>
                  <GoogleMark />
                  {going ? "Redirecting to Google…" : "Continue with Google"}
                </motion.button>
                <p className="sub" style={{ fontSize: 12 }}>
                  Choose the {data.email} account — any other Google account will be refused.
                </p>
              </div>
            </>
          ) : (
            <>
              <h1>Accept invitation</h1>
              <p className="sub">
                {data.inviter} invited <strong>{data.email}</strong> as <strong>{data.role === "owner" ? "Owner" : "Member"}</strong>.
              </p>
              <form
                className="login-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (code.length === 6) verify.mutate(code);
                }}
              >
                <label style={{ gap: 10 }}>
                  Invitation code
                  <InputOTP
                    maxLength={6}
                    pattern={REGEXP_ONLY_DIGITS}
                    value={code}
                    onChange={setCode}
                    onComplete={(v: string) => verify.mutate(v)}
                    disabled={verify.isPending || !!closed}
                    autoFocus
                    aria-invalid={verify.isError || undefined}
                    containerClassName="justify-center"
                  >
                    <InputOTPGroup>
                      <InputOTPSlot index={0} className={slot} />
                      <InputOTPSlot index={1} className={slot} />
                      <InputOTPSlot index={2} className={slot} />
                    </InputOTPGroup>
                    <InputOTPSeparator />
                    <InputOTPGroup>
                      <InputOTPSlot index={3} className={slot} />
                      <InputOTPSlot index={4} className={slot} />
                      <InputOTPSlot index={5} className={slot} />
                    </InputOTPGroup>
                  </InputOTP>
                </label>
                <AnimatePresence>
                  {verify.error && (
                    <motion.div className="login-error" role="alert" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}>
                      {(verify.error as Error).message}
                    </motion.div>
                  )}
                </AnimatePresence>
                <motion.button className="primary" type="submit" disabled={code.length !== 6 || verify.isPending || !!closed} whileTap={{ scale: 0.98 }}>
                  {verify.isPending ? "Checking…" : "Verify code"}
                </motion.button>
                <p className="sub" style={{ fontSize: 12 }}>
                  Expires {new Date(data.expires).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}. 5 wrong attempts cancel the invitation.
                </p>
              </form>
            </>
          )}
        </motion.div>
      </div>
    </div>
  );
}
