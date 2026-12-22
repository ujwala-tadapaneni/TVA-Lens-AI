"use client";

import { WifiOff } from "lucide-react";
import { AnimatePresence, motion } from "framer-motion";
import { useOnlineStatus } from "@/hooks/useOnlineStatus";

export function OfflineBanner() {
  const isOnline = useOnlineStatus();

  return (
    <AnimatePresence>
      {!isOnline && (
        <motion.div
          initial={{ y: -48, opacity: 0 }}
          animate={{ y: 0, opacity: 1 }}
          exit={{ y: -48, opacity: 0 }}
          className="no-print fixed top-3 left-1/2 z-[60] flex -translate-x-1/2 items-center gap-2.5 rounded-full border border-amber-500/40 bg-[#0B1220]/95 px-4 py-2 text-xs font-medium text-amber-300 shadow-2xl backdrop-blur-md"
        >
          <WifiOff className="size-3.5 shrink-0" />
          <span>
            Network connection lost. Cached GIS telemetry & local mock engine active.
          </span>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
