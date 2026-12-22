"use client";

import { AlertTriangle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";

interface ErrorCardProps {
  title?: string;
  message: string;
  onRetry?: () => void;
}

export function ErrorCard({
  title = "Satellite Telemetry Interrupted",
  message,
  onRetry,
}: ErrorCardProps) {
  return (
    <Card className="border-red-500/35 bg-[#111C2E]/90 text-slate-100 shadow-xl">
      <CardContent className="flex flex-col items-start justify-between gap-4 p-5 sm:flex-row sm:items-center">
        <div className="flex items-start gap-3">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-red-500/30 bg-red-500/10 text-red-400">
            <AlertTriangle className="size-5" />
          </div>
          <div>
            <h3 className="text-sm font-semibold text-white">{title}</h3>
            <p className="mt-1 text-xs leading-relaxed text-slate-400">{message}</p>
          </div>
        </div>
        {onRetry && (
          <Button
            onClick={onRetry}
            variant="outline"
            size="sm"
            className="shrink-0 border-[#203047] bg-[#0B1220] text-slate-100 hover:border-[#00E5A0]/50 hover:text-[#00E5A0]"
          >
            <RefreshCw className="mr-1.5 size-3.5" />
            Retry Sync
          </Button>
        )}
      </CardContent>
    </Card>
  );
}
