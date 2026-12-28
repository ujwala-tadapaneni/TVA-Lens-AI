"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, ArrowLeft, CheckCircle2, Loader2, Mail } from "lucide-react";
import { AuthShell } from "@/components/auth/AuthShell";
import { useAuth } from "@/components/auth/AuthProvider";
import { Button } from "@/components/ui/button";
import { supabase } from "@/lib/supabase";

export default function ForgotPasswordPage() {
  const { isCloudConfigured } = useAuth();
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [sent, setSent] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const timer = window.setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => window.clearTimeout(timer);
  }, [cooldown]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!supabase) {
      setError("Supabase authentication is not configured in this environment.");
      return;
    }
    const cleanEmail = email.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      setError("Enter a valid email address.");
      return;
    }
    setSubmitting(true);
    try {
      const redirectTo = `${window.location.origin}/reset-password`;
      const { error: resetError } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
        redirectTo,
      });
      if (resetError) {
        setError("Unable to send recovery email right now. Please try again later.");
        return;
      }
      setSent(true);
      setCooldown(60);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthShell
      title="Reset your password"
      subtitle="Enter your account email and we will send a secure password recovery link."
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

      {sent && (
        <div className="flex items-start gap-2.5 rounded-lg border border-[#00E5A0]/35 bg-[#00E5A0]/10 p-3 text-xs text-[#00E5A0]">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0" />
          <span>
            If an account matches that email, a password recovery link has been sent. Check your
            inbox and spam folder.
          </span>
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div className="space-y-1.5">
          <label htmlFor="forgot-email" className="text-xs font-medium text-slate-300">
            Email address
          </label>
          <input
            id="forgot-email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@example.com"
            className="h-10 w-full rounded-lg border border-[#203047] bg-[#060B14] px-3 text-sm text-white placeholder-slate-500 outline-none focus:border-[#00E5A0]"
          />
        </div>

        <Button
          type="submit"
          disabled={submitting || cooldown > 0 || !isCloudConfigured}
          className="h-10 w-full gap-2 bg-[#00E5A0] font-semibold text-[#060B14] hover:bg-[#00cf91]"
        >
          {submitting ? (
            <>
              <Loader2 className="size-4 animate-spin" />
              Sending link...
            </>
          ) : (
            <>
              <Mail className="size-4" />
              {cooldown > 0 ? `Resend in ${cooldown}s` : "Send recovery link"}
            </>
          )}
        </Button>
      </form>

      <Link
        href="/login"
        className="flex items-center justify-center gap-1.5 text-xs text-slate-400 hover:text-white"
      >
        <ArrowLeft className="size-3.5" />
        Back to Sign In
      </Link>
    </AuthShell>
  );
}
