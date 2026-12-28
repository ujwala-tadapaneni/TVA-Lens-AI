"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, Eye, EyeOff, KeyRound, Loader2 } from "lucide-react";
import { AuthShell } from "@/components/auth/AuthShell";
import { Button } from "@/components/ui/button";
import { supabase } from "@/lib/supabase";

export default function ResetPasswordPage() {
  const [ready, setReady] = useState(false);
  const [hasSession, setHasSession] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!supabase) {
      setReady(true);
      return;
    }
    let active = true;
    const { data: sub } = supabase.auth.onAuthStateChange((event, session) => {
      if (!active) return;
      if (event === "PASSWORD_RECOVERY" || session) {
        setHasSession(true);
        setReady(true);
      }
    });
    void supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      setHasSession(Boolean(data.session));
      setReady(true);
    });
    return () => {
      active = false;
      sub.subscription.unsubscribe();
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!supabase) {
      setError("Supabase authentication is not configured.");
      return;
    }
    if (password.length < 8) {
      setError("Password must be at least 8 characters long.");
      return;
    }
    if (password !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setSubmitting(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) {
        setError(updateError.message);
        return;
      }
      setDone(true);
    } finally {
      setSubmitting(false);
    }
  };

  if (done) {
    return (
      <AuthShell
        title="Password updated"
        subtitle="Your account password has been changed securely."
      >
        <div className="space-y-4 text-center">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full border border-[#00E5A0]/40 bg-[#00E5A0]/15">
            <CheckCircle2 className="size-6 text-[#00E5A0]" />
          </div>
          <p className="text-sm text-slate-300">
            You can now continue to your TVA Lens AI dashboard or sign in with your new password.
          </p>
          <div className="flex flex-col gap-2">
            <Link href="/account/dashboard">
              <Button className="w-full bg-[#00E5A0] font-semibold text-[#060B14] hover:bg-[#00cf91]">
                Go to Dashboard
              </Button>
            </Link>
            <Link href="/login">
              <Button
                variant="outline"
                className="w-full border-[#203047] bg-[#060B14] text-slate-200 hover:bg-[#111C2E]"
              >
                Return to Sign In
              </Button>
            </Link>
          </div>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Set a new password"
      subtitle="Choose a strong password to secure your TVA Lens AI account."
    >
      {!ready ? (
        <div className="flex items-center justify-center gap-2 py-8 text-sm text-slate-400">
          <Loader2 className="size-4 animate-spin" />
          Verifying recovery link...
        </div>
      ) : !hasSession ? (
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 rounded-lg border border-amber-500/35 bg-amber-500/10 p-3 text-xs text-amber-200">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <span>
              This recovery link is invalid or has expired. Request a new password reset email to
              continue.
            </span>
          </div>
          <Link href="/forgot-password">
            <Button className="w-full bg-[#00E5A0] font-semibold text-[#060B14] hover:bg-[#00cf91]">
              Request new link
            </Button>
          </Link>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-lg border border-red-500/35 bg-red-500/10 p-3 text-xs text-red-200"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="reset-password" className="text-xs font-medium text-slate-300">
              New password
            </label>
            <div className="relative">
              <input
                id="reset-password"
                type={showPassword ? "text" : "password"}
                autoComplete="new-password"
                required
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 8 characters"
                className="h-10 w-full rounded-lg border border-[#203047] bg-[#060B14] pr-10 pl-3 text-sm text-white placeholder-slate-500 outline-none focus:border-[#00E5A0]"
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                aria-label={showPassword ? "Hide password" : "Show password"}
                className="absolute top-1/2 right-2.5 -translate-y-1/2 text-slate-400 hover:text-white"
              >
                {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="reset-confirm" className="text-xs font-medium text-slate-300">
              Confirm new password
            </label>
            <input
              id="reset-confirm"
              type={showPassword ? "text" : "password"}
              autoComplete="new-password"
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter your new password"
              className="h-10 w-full rounded-lg border border-[#203047] bg-[#060B14] px-3 text-sm text-white placeholder-slate-500 outline-none focus:border-[#00E5A0]"
            />
          </div>

          <Button
            type="submit"
            disabled={submitting}
            className="h-10 w-full gap-2 bg-[#00E5A0] font-semibold text-[#060B14] hover:bg-[#00cf91]"
          >
            {submitting ? (
              <>
                <Loader2 className="size-4 animate-spin" />
                Updating password...
              </>
            ) : (
              <>
                <KeyRound className="size-4" />
                Update Password
              </>
            )}
          </Button>
        </form>
      )}
    </AuthShell>
  );
}
