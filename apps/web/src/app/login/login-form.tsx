"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { authClient } from "@/lib/auth-client";
import { GoogleMark } from "./google-mark";

const BLOCKED = "This Google account hasn't been added to Smarty ERP yet. Contact your admin to get access — they've been notified.";

/** Google sends people back to /login?error=<code> when sign-in is refused. */
function messageFor(code: string | null) {
  if (!code) return "";
  const c = code.toLowerCase();
  if (c === "access_denied") return "Google sign-in was cancelled.";
  if (c === "not_added" || c.includes("signup_disabled") || c === "unable_to_create_user" || c.includes("not_allowed") || c.includes("forbidden")) return BLOCKED;
  return "Google sign-in failed. Please try again.";
}

const noSubscribe = () => () => {};
/** The desktop app (Windows and Mac) adds "CrossyERPDesktop" to its user agent (apps/desktop/src-tauri/src/lib.rs). */
function useIsDesktopApp() {
  return useSyncExternalStore(
    noSubscribe,
    () => navigator.userAgent.includes("CrossyERPDesktop"),
    () => false,
  );
}

type DesktopRequest = { id: string; secret: string; code: string; url: string };

export function LoginForm({ errorCode = null, next }: { errorCode?: string | null; next?: string }) {
  const desktop = useIsDesktopApp();
  const [error, setError] = useState(() => messageFor(errorCode));
  const [busy, setBusy] = useState(false);
  const [request, setRequest] = useState<DesktopRequest | null>(null);

  const signIn = async () => {
    setBusy(true);
    setError("");
    const { error: err } = await authClient.signIn.social({ provider: "google", callbackURL: next ?? "/", errorCallbackURL: next ? `/login?next=${encodeURIComponent(next)}` : "/login" });
    // On success the browser is already on its way to Google.
    if (err) {
      setBusy(false);
      setError(err.status === 429 ? "Too many attempts. Wait a minute and try again." : "Could not start Google sign-in. Please try again.");
    }
  };

  /** Desktop: Google refuses embedded windows, so sign-in happens in the system browser. */
  const signInDesktop = async () => {
    setBusy(true);
    setError("");
    const res = await fetch("/api/auth/desktop/begin", { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" }).catch(() => null);
    if (!res?.ok) {
      setBusy(false);
      setError(res?.status === 429 ? "Too many attempts. Wait a minute and try again." : "Could not start sign-in. Please try again.");
      return;
    }
    const r = (await res.json()) as DesktopRequest;
    setRequest(r);
    setBusy(false);
    openInBrowser(r.url);
  };

  return (
    <div className="login-wrap">
      <motion.div className="login-brand smarty-brand" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.5 }}>
        <div className="smarty-logo-row">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <motion.img
            src="/brand/smarty-mark-256.png"
            alt=""
            initial={{ scale: 0.9, opacity: 0 }}
            animate={{ scale: 1, opacity: 1 }}
            transition={{ type: "spring", stiffness: 120, damping: 16, delay: 0.1 }}
          />
          <span>Smarty ERP</span>
        </div>
        <div className="login-copy">
          <h2>
            Multi-company accounting
            <br />
            built for Pakistan.
          </h2>
          <p>PKR ledgers, invoicing, bank reconciliation and consolidated CEO reporting across every company in your group — in one workspace.</p>
          <ul className="smarty-points">
            <li>Combined dashboard for all your companies</li>
            <li>CEO, Chartered Accountant, Admin and Member roles</li>
            <li>Works with Claude through the Smarty ERP connector</li>
          </ul>
        </div>
        <small className="smarty-foot">© Smarty ERP</small>
      </motion.div>
      <div className="login-panel">
        <motion.div className="login-card" initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} transition={{ type: "spring", stiffness: 200, damping: 22 }}>
          {request ? (
            <DesktopWaiting
              request={request}
              onCancel={() => setRequest(null)}
              onExpired={() => {
                setRequest(null);
                setError("The sign-in request expired. Please try again.");
              }}
            />
          ) : (
            <>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brand/smarty-mark-256.png" alt="" className="smarty-card-mark" />
              <h1>Sign in to Smarty ERP</h1>
              <p className="sub">Use the Google account your admin added to access your companies, invoices and live reports.</p>
              <div className="login-form">
                <AnimatePresence>
                  {error && (
                    <motion.div className="login-error" role="alert" initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }}>
                      {error}
                    </motion.div>
                  )}
                </AnimatePresence>
                <motion.button type="button" className="google-btn" onClick={desktop ? signInDesktop : signIn} disabled={busy} whileTap={{ scale: 0.98 }}>
                  <GoogleMark />
                  {busy ? (desktop ? "Opening your browser…" : "Redirecting to Google…") : "Sign in with Google"}
                </motion.button>
                <p className="sub" style={{ fontSize: 12 }}>
                  {desktop ? "Sign-in opens in your web browser, then this app signs in automatically." : "Only people added by the CEO or a company admin can sign in."}
                </p>
              </div>
            </>
          )}
        </motion.div>
      </div>
    </div>
  );
}

/** The desktop app intercepts this navigation and opens the URL in the default browser. */
function openInBrowser(url: string) {
  window.location.href = url;
}

function DesktopWaiting({ request, onCancel, onExpired }: { request: DesktopRequest; onCancel: () => void; onExpired: () => void }) {
  const expired = useRef(onExpired);
  useEffect(() => {
    expired.current = onExpired;
  });
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const poll = async () => {
      const res = await fetch("/api/auth/desktop/poll", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: request.id, secret: request.secret }),
      }).catch(() => null);
      const body = res?.ok ? await res.json().catch(() => null) : null;
      if (stopped) return;
      if (body?.status === "approved") return window.location.replace("/");
      if (body?.status === "expired" || body?.status === "invalid") return expired.current();
      timer = setTimeout(poll, 2000);
    };
    timer = setTimeout(poll, 2000);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [request]);

  return (
    <>
      <h1>Continue in your browser</h1>
      <p className="sub">Sign in with Google in the browser window that just opened, check this code matches, then click Approve.</p>
      <div className="desktop-code" aria-label="Confirmation code">
        {request.code}
      </div>
      <div className="login-form">
        <p className="sub" style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span className="desktop-pulse" aria-hidden="true" /> Waiting for approval…
        </p>
        <button type="button" onClick={() => openInBrowser(request.url)}>
          Open the browser again
        </button>
        <button type="button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </>
  );
}
