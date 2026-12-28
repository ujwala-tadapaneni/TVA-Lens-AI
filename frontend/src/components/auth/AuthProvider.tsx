"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import type { Session, User } from "@supabase/supabase-js";
import { cloud, supabase } from "@/lib/supabase";
import {
  ACTIVE_ANALYSIS_STORAGE_KEY,
  setActiveStorageScope,
  useTerraStore,
} from "@/store/useTerraStore";

interface AuthContextValue {
  user: User | null;
  session: Session | null;
  loading: boolean;
  isCloudConfigured: boolean;
  signOut: () => Promise<void>;
  refreshSession: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  session: null,
  loading: false,
  isCloudConfigured: false,
  signOut: async () => {},
  refreshSession: async () => {},
});

export function safeNextPath(raw: string | null | undefined, fallback = "/account/dashboard"): string {
  if (!raw) return fallback;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return fallback;
  if (raw.startsWith("/login") || raw.startsWith("/signup") || raw.startsWith("/auth/callback")) {
    return fallback;
  }
  return raw;
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState<boolean>(cloud);
  const prevUserIdRef = useRef<string | null>(null);
  const resetForAccountChange = useTerraStore((s) => s.resetWorkspace);

  const applySession = useCallback(
    (nextSession: Session | null) => {
      const nextId = nextSession?.user?.id ?? null;
      if (prevUserIdRef.current && prevUserIdRef.current !== nextId) {
        try {
          window.localStorage.removeItem(ACTIVE_ANALYSIS_STORAGE_KEY);
          window.localStorage.removeItem(`terralens.${prevUserIdRef.current}.analysisId`);
        } catch {
          // Ignore storage errors
        }
        resetForAccountChange();
      }
      prevUserIdRef.current = nextId;
      setActiveStorageScope(nextId);
      setSession(nextSession);
      setLoading(false);
    },
    [resetForAccountChange]
  );

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }

    let active = true;
    void supabase.auth
      .getSession()
      .then(({ data }) => {
        if (active) applySession(data.session ?? null);
      })
      .catch(() => {
        if (active) applySession(null);
      });

    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      if (active) applySession(nextSession ?? null);
    });

    return () => {
      active = false;
      data.subscription.unsubscribe();
    };
  }, [applySession]);

  const signOut = useCallback(async () => {
    const currentId = session?.user?.id ?? null;
    if (supabase) {
      await supabase.auth.signOut({ scope: "local" });
    }
    try {
      window.localStorage.removeItem(ACTIVE_ANALYSIS_STORAGE_KEY);
      if (currentId) {
        window.localStorage.removeItem(`terralens.${currentId}.analysisId`);
      }
    } catch {
      // Ignore storage errors
    }
    setActiveStorageScope(null);
    resetForAccountChange();
    setSession(null);
  }, [resetForAccountChange, session?.user?.id]);

  const refreshSession = useCallback(async () => {
    if (!supabase) return;
    const { data } = await supabase.auth.refreshSession();
    applySession(data.session ?? null);
  }, [applySession]);

  return (
    <AuthContext.Provider
      value={{
        user: session?.user ?? null,
        session,
        loading,
        isCloudConfigured: cloud,
        signOut,
        refreshSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
