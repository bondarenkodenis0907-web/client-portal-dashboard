"use client";

/* eslint-disable @next/next/no-img-element -- provider QR is rendered locally, never sent to an image optimizer */

import { useState, useEffect, useRef, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";

type Status = "optional" | "required" | "verified";
type Factor = { id: string; label: string };
type Enrollment = { id: string; qr: string; secret: string };

export function MfaForm({ status }: { status: Status }) {
  const [supabase] = useState(createClient);
  const router = useRouter();
  const [factors, setFactors] = useState<Factor[] | null>(null);
  const [otherVerified, setOtherVerified] = useState(false);
  const [unfinished, setUnfinished] = useState<string[]>([]);
  const [active, setActive] = useState("");
  const [enrollment, setEnrollment] = useState<Enrollment | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);

  useEffect(() => {
    if (status === "verified") return;
    let live = true;
    void supabase.auth.mfa
      .listFactors()
      .then(({ data, error }) => {
        if (!live) return;
        if (error) {
          setError(
            "Could not load your authentication methods. Reload to try again.",
          );
          return;
        }
        const available = data.totp.map((factor, index) => ({
          id: factor.id,
          label: factor.friendly_name || `Authenticator ${index + 1}`,
        }));
        setFactors(available);
        setOtherVerified(
          data.all.some(
            (f) => f.status === "verified" && f.factor_type !== "totp",
          ),
        );
        setUnfinished(
          data.all
            .filter(
              (f) => f.status === "unverified" && f.factor_type === "totp",
            )
            .map((f) => f.id),
        );
        setActive(available[0]?.id ?? "");
      })
      .catch(() => {
        if (live)
          setError(
            "Authentication is temporarily unavailable. Reload to try again.",
          );
      });
    return () => {
      live = false;
    };
  }, [status, supabase]);

  async function perform(action: () => Promise<void>, fallback: string) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    try {
      await action();
    } catch {
      setError(fallback);
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  async function setup() {
    await perform(async () => {
      // Only abandoned, unverified TOTP enrollments are replaced, on explicit click.
      for (const id of unfinished) {
        const { error } = await supabase.auth.mfa.unenroll({ factorId: id });
        if (error) throw error;
      }
      setUnfinished([]);
      const { data, error } = await supabase.auth.mfa.enroll({
        factorType: "totp",
        issuer: "Client Portal",
      });
      if (error) throw error;
      setEnrollment({
        id: data.id,
        qr: data.totp.qr_code,
        secret: data.totp.secret,
      });
      setActive(data.id);
    }, "Could not start setup. Reload and try again, or contact the portal administrator.");
  }
  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!active || !/^\d{6}$/.test(code)) return;
    await perform(async () => {
      const { error } = await supabase.auth.mfa.challengeAndVerify({
        factorId: active,
        code,
      });
      if (error) throw error;
      setCode("");
      setEnrollment(null);
      router.replace("/dashboard");
      router.refresh();
    }, "Code not accepted. Check the authenticator and phone time, then try a new code.");
  }
  async function signOut() {
    await perform(async () => {
      const { error } = await supabase.auth.signOut({ scope: "local" });
      if (error) throw error;
      router.replace("/login");
      router.refresh();
    }, "Could not sign out. Please try again.");
  }

  return (
    <main className="min-h-screen bg-slate-50 p-4 text-slate-900 sm:p-8">
      <section className="mx-auto mt-8 max-w-lg space-y-5 rounded-xl border border-slate-200 bg-white p-6">
        <h1 className="text-xl font-semibold">Two-factor authentication</h1>
        {status === "verified" ? (
          <p role="status">
            Your session has been verified with a second factor.
          </p>
        ) : (
          <>
            <p className="text-sm text-slate-600">
              {status === "required"
                ? "Verify your second factor before opening the service workspace."
                : "Protect your staff account with an authenticator app. After setup, it will be required at sign-in."}
            </p>
            {factors === null && !error && (
              <p role="status">Loading authentication methods…</p>
            )}
            {factors?.length === 0 && !enrollment && !otherVerified && (
              <div className="space-y-3">
                <p className="text-sm">
                  Use an authenticator such as Google Authenticator or Microsoft
                  Authenticator. Keep your setup secret private.
                </p>
                <button
                  type="button"
                  disabled={busy}
                  onClick={setup}
                  className="rounded-lg bg-blue-700 px-4 py-2 text-white disabled:opacity-50"
                >
                  {unfinished.length
                    ? "Replace unfinished setup"
                    : "Set up authenticator"}
                </button>
              </div>
            )}
            {otherVerified && factors?.length === 0 && (
              <p role="alert">
                This account has a different verification method. Contact your
                portal administrator for help; do not remove an existing factor
                to bypass verification.
              </p>
            )}
            {enrollment && (
              <div className="space-y-3">
                <p className="text-sm">
                  Scan this code, or enter the setup key manually on your phone.
                </p>
                {/* The provider's SVG is used only as an image, never inserted as HTML. */}
                {enrollment.qr.startsWith("data:image/svg+xml;") && (
                  <img
                    src={enrollment.qr}
                    alt="Authenticator setup QR code"
                    width={200}
                    height={200}
                  />
                )}
                <p
                  className="break-all rounded bg-slate-100 p-3 font-mono text-sm"
                  aria-label="Authenticator setup key"
                >
                  {enrollment.secret}
                </p>
                <p className="text-xs text-slate-500">
                  Do not share this key or take screenshots of it.
                </p>
              </div>
            )}
            {active && (
              <form className="space-y-3" onSubmit={verify}>
                {factors && factors.length > 1 && (
                  <label className="block text-sm">
                    Authenticator
                    <select
                      value={active}
                      onChange={(event) => {
                        setActive(event.target.value);
                        setCode("");
                      }}
                      className="mt-1 block w-full rounded border p-2"
                      disabled={busy}
                    >
                      {factors.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.label}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label htmlFor="mfa-code" className="block text-sm font-medium">
                  Six-digit code
                </label>
                <input
                  id="mfa-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9]{6}"
                  maxLength={6}
                  required
                  value={code}
                  onChange={(event) =>
                    setCode(event.target.value.replace(/\D/g, ""))
                  }
                  disabled={busy}
                  className="w-full rounded border border-slate-300 p-3 font-mono text-lg"
                />
                <button
                  type="submit"
                  disabled={busy || code.length !== 6}
                  className="rounded-lg bg-blue-700 px-4 py-2 text-white disabled:opacity-50"
                >
                  Verify code
                </button>
              </form>
            )}
          </>
        )}
        {error && (
          <p
            role="alert"
            className="rounded bg-red-50 p-3 text-sm text-red-700"
          >
            {error}
          </p>
        )}
        <div className="flex flex-wrap gap-4 border-t pt-4 text-sm">
          {status !== "required" && !enrollment && (
            <Link href="/dashboard" className="font-medium text-blue-700">
              Back to dashboard
            </Link>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={signOut}
            className="font-medium text-slate-700"
          >
            Sign out
          </button>
        </div>
        <p className="text-xs text-slate-500">
          Lost your authenticator? Contact your portal administrator. Password
          reset alone does not remove MFA.
        </p>
      </section>
    </main>
  );
}
