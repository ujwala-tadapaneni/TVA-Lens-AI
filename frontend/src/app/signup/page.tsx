"use client";

import { Suspense, useMemo, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { AlertCircle, CheckCircle2, Eye, EyeOff, Loader2, MailCheck, UserPlus } from "lucide-react";
import { AuthShell } from "@/components/auth/AuthShell";
import { safeNextPath, useAuth } from "@/components/auth/AuthProvider";
import { Button } from "@/components/ui/button";
import { supabase } from "@/lib/supabase";

function scorePassword(password: string): { score: number; label: string; color: string } {
  let score = 0;
  if (password.length >= 8) score += 1;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score += 1;
  if (/\d/.test(password)) score += 1;
  if (/[^A-Za-z0-9]/.test(password)) score += 1;
  if (score <= 1) return { score, label: "Weak", color: "bg-red-500" };
  if (score === 2) return { score, label: "Fair", color: "bg-amber-400" };
  if (score === 3) return { score, label: "Good", color: "bg-[#00C8FF]" };
  return { score, label: "Strong", color: "bg-[#00E5A0]" };
}

function SignupForm() {
  const params = useSearchParams();
  const nextPath = safeNextPath(params.get("next"));
  const { isCloudConfigured } = useAuth();

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [resending, setResending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [verificationSent, setVerificationSent] = useState(false);
  const [resendNotice, setResendNotice] = useState<string | null>(null);

  const strength = useMemo(() => scorePassword(password), [password]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!supabase) {
      setError("Supabase authentication is not configured in this environment.");
      return;
    }
    const cleanName = fullName.trim();
    const cleanEmail = email.trim();
    if (!cleanName) {
      setError("Enter your full name.");
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError("Enter a valid email address.");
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
    if (!acceptedTerms) {
      setError("Please accept the Terms and Privacy Policy to create an account.");
      return;
    }

    setSubmitting(true);
    try {
      const emailRedirectTo = `${window.location.origin}/auth/callback?next=${encodeURIComponent(nextPath)}`;
      const { data, error: signUpError } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
        options: {
          emailRedirectTo,
          data: { full_name: cleanName },
        },
      });
      if (signUpError) {
        setError(signUpError.message);
        return;
      }
      if (data.session) {
        window.location.assign(nextPath);
        return;
      }
      setVerificationSent(true);
    } catch {
      setError("Unable to create your account right now. Please try again.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleResend = async () => {
    if (!supabase || !email.trim()) return;
    setResending(true);
    setResendNotice(null);
    try {
      const { error: resendError } = await supabase.auth.resend({
        type: "signup",
        email: email.trim(),
        options: {
          emailRedirectTo: `${window.location.origin}/auth/callback?next=${encodeURIComponent(nextPath)}`,
        },
      });
      if (resendError) {
        setResendNotice(resendError.message);
      } else {
        setResendNotice("Verification email sent. Check your inbox and spam folder.");
      }
    } finally {
      setResending(false);
    }
  };

  if (verificationSent) {
    return (
      <AuthShell
        title="Verify your email"
        subtitle="We sent a confirmation link to activate your TVA Lens AI account."
      >
        <div className="space-y-4 text-center">
          <div className="mx-auto flex size-12 items-center justify-center rounded-full border border-[#00E5A0]/40 bg-[#00E5A0]/15">
            <MailCheck className="size-6 text-[#00E5A0]" />
          </div>
          <p className="text-sm text-slate-300">
            Check <span className="font-medium text-white">{email.trim()}</span> and click the
            verification link to sign in to your private workspace.
          </p>
          {resendNotice && (
            <p className="rounded-lg border border-[#203047] bg-[#060B14] p-2.5 text-xs text-slate-300">
              {resendNotice}
            </p>
          )}
          <div className="flex flex-col gap-2 pt-2">
            <Button
              type="button"
              variant="outline"
              onClick={handleResend}
              disabled={resending}
              className="border-[#203047] bg-[#060B14] text-slate-200 hover:bg-[#111C2E]"
            >
              {resending ? <Loader2 className="mr-2 size-4 animate-spin" /> : null}
              Resend verification email
            </Button>
            <Link href="/login">
              <Button className="w-full bg-[#00E5A0] font-semibold text-[#060B14] hover:bg-[#00cf91]">
                Go to Sign In
              </Button>
            </Link>
          </div>
        </div>
      </AuthShell>
    );
  }

  return (
    <AuthShell
      title="Create your account"
      subtitle="Start running private Sentinel-2 and Dynamic World land transformation analyses."
    >
      {error && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-red-500/35 bg-red-500/10 p-3 text-xs text-red-200"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-3.5">
        <div className="space-y-1">
          <label htmlFor="signup-name" className="text-xs font-medium text-slate-300">
            Full name
          </label>
          <input
            id="signup-name"
            type="text"
            autoComplete="name"
            required
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Alex Rivera"
            className="h-10 w-full rounded-lg border border-[#203047] bg-[#060B14] px-3 text-sm text-white placeholder-slate-500 outline-none focus:border-[#00E5A0]"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="signup-email" className="text-xs font-medium text-slate-300">
            Email address
          </label>
          <input
            id="signup-email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="h-10 w-full rounded-lg border border-[#203047] bg-[#060B14] px-3 text-sm text-white placeholder-slate-500 outline-none focus:border-[#00E5A0]"
          />
        </div>

        <div className="space-y-1">
          <label htmlFor="signup-password" className="text-xs font-medium text-slate-300">
            Password
          </label>
          <div className="relative">
            <input
              id="signup-password"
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
          {password && (
            <div className="space-y-1 pt-1">
              <div className="flex gap-1">
                {[1, 2, 3, 4].map((step) => (
                  <div
                    key={step}
                    className={`h-1 flex-1 rounded-full ${
                      step <= strength.score ? strength.color : "bg-[#203047]"
                    }`}
                  />
                ))}
              </div>
              <p className="text-[11px] text-slate-400">Strength: {strength.label}</p>
            </div>
          )}
        </div>

        <div className="space-y-1">
          <label htmlFor="signup-confirm" className="text-xs font-medium text-slate-300">
            Confirm password
          </label>
          <input
            id="signup-confirm"
            type={showPassword ? "text" : "password"}
            autoComplete="new-password"
            required
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            placeholder="Re-enter your password"
            className="h-10 w-full rounded-lg border border-[#203047] bg-[#060B14] px-3 text-sm text-white placeholder-slate-500 outline-none focus:border-[#00E5A0]"
          />
          {confirmPassword && password === confirmPassword && (
            <p className="flex items-center gap-1 text-[11px] text-[#00E5A0]">
              <CheckCircle2 className="size-3" /> Passwords match
            </p>
          )}
        </div>

        <label className="flex items-start gap-2.5 pt-1 text-xs text-slate-400">
          <input
            type="checkbox"
            checked={acceptedTerms}
            onChange={(e) => setAcceptedTerms(e.target.checked)}
            className="mt-0.5 size-4 rounded border-[#203047] accent-[#00E5A0]"
          />
          <span>
            I agree to the Terms of Use and Privacy Policy for storing my analyses and reports
            privately in TVA Lens AI.
          </span>
        </label>

        <Button
          type="submit"
          disabled={submitting || !isCloudConfigured}
          className="h-10 w-full gap-2 bg-[#00E5A0] font-semibold text-[#060B14] hover:bg-[#00cf91]"
        >
          {submitting ? (
            <>
              <Loader2 className="size-4 animate-spin" />
              Creating account...
            </>
          ) : (
            <>
              <UserPlus className="size-4" />
              Create Account
            </>
          )}
        </Button>
      </form>

      <p className="text-center text-xs text-slate-400">
        Already have an account?{" "}
        <Link href="/login" className="font-medium text-[#00E5A0] hover:underline">
          Sign in
        </Link>
      </p>
    </AuthShell>
  );
}

export default function SignupPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#060B14]" />}>
      <SignupForm />
    </Suspense>
  );
}
