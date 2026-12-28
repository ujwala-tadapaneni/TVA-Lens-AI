"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, Loader2 } from "lucide-react";
import { AuthShell } from "@/components/auth/AuthShell";
import { safeNextPath } from "@/components/auth/AuthProvider";
import { Button } from "@/components/ui/button";
import { supabase } from "@/lib/supabase";

function CallbackHandler() {
  const router = useRouter();
  const params = useSearchParams();
  const nextPath = safeNextPath(params.get("next"));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const finish = async () => {
      if (!supabase) {
        if (active) setError("Supabase authentication is not configured.");
        return;
      }
      const errDesc = params.get("error_description") ?? params.get("error");
      if (errDesc) {
        if (active) setError(errDesc);
        return;
      }
      const code = params.get("code");
      if (code) {
        const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);
        if (exchangeError) {
          if (active) setError(exchangeError.message);
          return;
        }
      }
      const { data } = await supabase.auth.getSession();
      if (!active) return;
      if (data.session) {
        router.replace(nextPath);
      } else {
        setError("We could not complete sign-in. Please try logging in again.");
      }
    };
    void finish();
    return () => {
      active = false;
    };
  }, [nextPath, params, router]);

  return (
    <AuthShell
      title={error ? "Sign-in interrupted" : "Completing sign-in"}
      subtitle={
        error
          ? "There was a problem verifying your authentication callback."
          : "Verifying your session and redirecting to your workspace..."
      }
    >
      {error ? (
        <div className="space-y-4">
          <div className="flex items-start gap-2.5 rounded-lg border border-red-500/35 bg-red-500/10 p-3 text-xs text-red-200">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <span>{error}</span>
          </div>
          <Link href="/login">
            <Button className="w-full bg-[#00E5A0] font-semibold text-[#060B14] hover:bg-[#00cf91]">
              Back to Sign In
            </Button>
          </Link>
        </div>
      ) : (
        <div className="flex items-center justify-center gap-2 py-8 text-sm text-slate-300">
          <Loader2 className="size-4 animate-spin text-[#00E5A0]" />
          Signing you in...
        </div>
      )}
    </AuthShell>
  );
}

export default function AuthCallbackPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#060B14]" />}>
      <CallbackHandler />
    </Suspense>
  );
}
