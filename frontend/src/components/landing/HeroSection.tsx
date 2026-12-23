"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { ArrowRight, Play, Radar, Satellite } from "lucide-react";
import { AnimatedEarth } from "@/components/landing/AnimatedEarth";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";

const TELEMETRY_PILLS = [
  { label: "Spatial Resolution", value: "10m Sentinel-2" },
  { label: "Land-Cover Model", value: "Google Dynamic World" },
  { label: "Reference Validation", value: "Pending labels" },
];

export function HeroSection() {
  return (
    <section
      id="home"
      className="relative overflow-hidden border-b border-[#203047]/80 bg-[#060B14] gis-grid-bg"
    >
      <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-12 px-4 py-16 sm:px-6 lg:grid-cols-12 lg:px-8 lg:py-24">
        {/* Left Copy */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.55 }}
          className="relative z-10 space-y-6 lg:col-span-7"
        >
          <Badge
            variant="outline"
            className="gap-2 rounded-full border-[#00E5A0]/35 bg-[#00E5A0]/10 px-3.5 py-1 text-xs font-medium text-[#00E5A0]"
          >
            <Satellite className="size-3.5" />
            <span>Multi-Temporal Earth Observation Intelligence</span>
          </Badge>

          <h1 className="text-4xl font-bold tracking-tight text-white sm:text-5xl lg:text-6xl">
            Every Pixel Tells{" "}
            <span className="text-[#00E5A0]">a Story</span>
          </h1>

          <p className="max-w-2xl text-base leading-relaxed text-slate-300 sm:text-lg">
            Discover environmental changes using AI-powered satellite intelligence.
            Monitor deforestation, urban sprawl, coastal erosion, and hydrological
            shifts across any region in seconds.
          </p>

          <div className="flex flex-wrap items-center gap-3.5 pt-2">
            <Link href="/analysis">
              <Button
                size="lg"
                className="h-11 gap-2 rounded-xl bg-[#00E5A0] px-6 text-sm font-semibold text-[#060B14] shadow-[0_0_28px_rgba(0,229,160,0.3)] hover:bg-[#00E5A0]/90"
              >
                <Radar className="size-4" />
                <span>Launch Analysis</span>
                <ArrowRight className="size-4" />
              </Button>
            </Link>
            <Link href="/dashboard">
              <Button
                variant="outline"
                size="lg"
                className="h-11 gap-2 rounded-xl border-[#203047] bg-[#111C2E]/85 px-6 text-sm font-semibold text-slate-100 hover:border-[#00C8FF]/60 hover:bg-[#111C2E] hover:text-[#00C8FF]"
              >
                <Play className="size-4 fill-current" />
                <span>Explore Demo</span>
              </Button>
            </Link>
          </div>

          <div className="grid grid-cols-1 gap-3 pt-4 sm:grid-cols-3">
            {TELEMETRY_PILLS.map((item) => (
              <div
                key={item.label}
                className="glass-card rounded-xl px-4 py-3"
              >
                <p className="text-[11px] font-medium tracking-wider text-slate-400 uppercase">
                  {item.label}
                </p>
                <p className="mt-1 font-mono text-sm font-semibold text-[#00C8FF]">
                  {item.value}
                </p>
              </div>
            ))}
          </div>
        </motion.div>

        {/* Right Animated Earth */}
        <motion.div
          initial={{ opacity: 0, scale: 0.92 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.7, delay: 0.1 }}
          className="relative flex flex-col items-center justify-center lg:col-span-5"
        >
          <AnimatedEarth />

          {/* Telemetry Overlay Tag */}
          <div className="glass-panel mt-6 flex items-center gap-3 rounded-xl px-4 py-2.5 text-xs">
            <span className="size-2 rounded-full bg-[#00E5A0] animate-pulse" />
            <span className="font-mono text-slate-300">
              ACTIVE AOI: <strong className="text-white">17.6868°N, 83.2185°E</strong>
            </span>
            <span className="rounded bg-[#00C8FF]/15 px-2 py-0.5 font-mono text-[10px] font-semibold text-[#00C8FF]">
              VISAKHAPATNAM
            </span>
          </div>
        </motion.div>
      </div>
    </section>
  );
}
