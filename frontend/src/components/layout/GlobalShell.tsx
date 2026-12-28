"use client";

import { AuthProvider } from "@/components/auth/AuthProvider";
import { HistoryAccess } from "./HistoryAccess";
import { Toaster } from "sonner";
import { AiAssistant } from "@/components/chat/AiAssistant";
import { OfflineBanner } from "@/components/shared/OfflineBanner";
import { TooltipProvider } from "@/components/ui/tooltip";

export function GlobalShell({ children }: { children: React.ReactNode }) {
  return (
    <TooltipProvider>
      <AuthProvider>
        <OfflineBanner />
        <HistoryAccess>
          {children}
          <AiAssistant />
        </HistoryAccess>
        <Toaster
          theme="dark"
          position="top-right"
          toastOptions={{
            className:
              "border border-[#203047] bg-[#0B1220] text-slate-100 shadow-2xl",
          }}
        />
      </AuthProvider>
    </TooltipProvider>
  );
}
