"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, KeyRound, Loader2, LogOut, Save } from "lucide-react";
import { AccountShell } from "@/components/account/AccountShell";
import { useAuth } from "@/components/auth/AuthProvider";
import { Button } from "@/components/ui/button";
import { terraApi } from "@/lib/api";
import { supabase } from "@/lib/supabase";
import type { UserProfile } from "@/types";

export default function AccountProfilePage() {
  const router = useRouter();
  const { user, signOut } = useAuth();
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [fullName, setFullName] = useState("");
  const [organization, setOrganization] = useState("");
  const [occupation, setOccupation] = useState("");
  const [country, setCountry] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [pwSaving, setPwSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    terraApi
      .getProfile()
      .then((data) => {
        if (!active) return;
        setProfile(data);
        setFullName(data.full_name || "");
        setOrganization(data.organization || "");
        setOccupation(data.occupation || "");
        setCountry(data.country || "");
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : "Failed to load profile.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setNotice(null);
    setError(null);
    try {
      const updated = await terraApi.updateProfile({
        full_name: fullName.trim(),
        organization: organization.trim(),
        occupation: occupation.trim(),
        country: country.trim(),
      });
      setProfile(updated);
      setNotice("Profile updated successfully.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update profile.");
    } finally {
      setSaving(false);
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) return;
    if (newPassword.length < 8) {
      setError("New password must be at least 8 characters.");
      return;
    }
    setPwSaving(true);
    setNotice(null);
    setError(null);
    try {
      const { error: pwErr } = await supabase.auth.updateUser({ password: newPassword });
      if (pwErr) {
        setError(pwErr.message);
        return;
      }
      setNewPassword("");
      setNotice("Password changed successfully.");
    } finally {
      setPwSaving(false);
    }
  };

  return (
    <AccountShell
      title="My Profile"
      subtitle="Manage your personal details and account security."
      actions={
        <Button
          variant="outline"
          onClick={async () => {
            await signOut();
            router.replace("/login");
          }}
          className="gap-2 border-[#203047] bg-[#0B1220] text-slate-200 hover:border-red-500/40 hover:text-red-300"
        >
          <LogOut className="size-4" />
          Sign Out
        </Button>
      }
    >
      {notice && (
        <div className="flex items-center gap-2 rounded-xl border border-[#00E5A0]/35 bg-[#00E5A0]/10 p-3 text-xs text-[#00E5A0]">
          <CheckCircle2 className="size-4" />
          {notice}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-red-500/35 bg-red-500/10 p-3 text-xs text-red-200">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center gap-2 rounded-xl border border-[#203047] bg-[#0B1220] py-16 text-sm text-slate-400">
          <Loader2 className="size-4 animate-spin text-[#00E5A0]" />
          Loading profile...
        </div>
      ) : (
        <div className="grid gap-6 xl:grid-cols-2">
          <form
            onSubmit={handleSave}
            className="space-y-4 rounded-xl border border-[#203047] bg-[#0B1220] p-6"
          >
            <h2 className="text-sm font-semibold text-white">Profile Information</h2>
            <div className="space-y-1">
              <label className="text-xs text-slate-400">Email address</label>
              <input
                disabled
                value={user?.email ?? "Local workspace"}
                className="h-9 w-full rounded-lg border border-[#203047] bg-[#060B14]/60 px-3 text-xs text-slate-400"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="prof-name" className="text-xs text-slate-300">Full name</label>
              <input
                id="prof-name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#203047] bg-[#060B14] px-3 text-xs text-white outline-none focus:border-[#00E5A0]"
              />
            </div>
            <div className="space-y-1">
              <label htmlFor="prof-org" className="text-xs text-slate-300">Organization</label>
              <input
                id="prof-org"
                value={organization}
                onChange={(e) => setOrganization(e.target.value)}
                className="h-9 w-full rounded-lg border border-[#203047] bg-[#060B14] px-3 text-xs text-white outline-none focus:border-[#00E5A0]"
              />
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1">
                <label htmlFor="prof-role" className="text-xs text-slate-300">Occupation / Role</label>
                <input
                  id="prof-role"
                  value={occupation}
                  onChange={(e) => setOccupation(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[#203047] bg-[#060B14] px-3 text-xs text-white outline-none focus:border-[#00E5A0]"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="prof-country" className="text-xs text-slate-300">Country</label>
                <input
                  id="prof-country"
                  value={country}
                  onChange={(e) => setCountry(e.target.value)}
                  className="h-9 w-full rounded-lg border border-[#203047] bg-[#060B14] px-3 text-xs text-white outline-none focus:border-[#00E5A0]"
                />
              </div>
            </div>
            {profile?.created_at && (
              <p className="text-[11px] text-slate-500">
                Member since {new Date(profile.created_at).toLocaleDateString()}
              </p>
            )}
            <Button
              type="submit"
              disabled={saving}
              className="gap-2 bg-[#00E5A0] text-xs font-semibold text-[#060B14] hover:bg-[#00cf91]"
            >
              {saving ? <Loader2 className="size-3.5 animate-spin" /> : <Save className="size-3.5" />}
              Save Changes
            </Button>
          </form>

          <form
            onSubmit={handlePasswordChange}
            className="space-y-4 rounded-xl border border-[#203047] bg-[#0B1220] p-6"
          >
            <h2 className="text-sm font-semibold text-white">Change Password</h2>
            <p className="text-xs text-slate-400">
              Update your Supabase Auth password directly. Passwords are never stored in application
              tables.
            </p>
            <div className="space-y-1">
              <label htmlFor="prof-new-pw" className="text-xs text-slate-300">New password</label>
              <input
                id="prof-new-pw"
                type="password"
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Minimum 8 characters"
                className="h-9 w-full rounded-lg border border-[#203047] bg-[#060B14] px-3 text-xs text-white outline-none focus:border-[#00E5A0]"
              />
            </div>
            <Button
              type="submit"
              disabled={pwSaving || !supabase || !newPassword}
              className="gap-2 border border-[#203047] bg-[#111C2E] text-xs text-white hover:bg-[#192840]"
            >
              {pwSaving ? <Loader2 className="size-3.5 animate-spin" /> : <KeyRound className="size-3.5" />}
              Update Password
            </Button>
          </form>
        </div>
      )}
    </AccountShell>
  );
}
