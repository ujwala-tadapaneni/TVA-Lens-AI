"use client";

import { motion } from "framer-motion";
import {
  CalendarRange,
  Cpu,
  FileCheck2,
  MapPinned,
  SplitSquareHorizontal,
} from "lucide-react";

const STEPS = [
  {
    step: "01",
    title: "Select Region or Draw AOI",
    description:
      "Search benchmark regions or sketch custom polygon & rectangle boundaries directly on the MapLibre canvas.",
    icon: MapPinned,
  },
  {
    step: "02",
    title: "Set Temporal Window",
    description:
      "Choose baseline and comparison years alongside buffer radius to isolate multi-year land dynamics.",
    icon: CalendarRange,
  },
  {
    step: "03",
    title: "Run Spectral AI Pipeline",
    description:
      "Compute NDVI, NDWI, and NDBI indices and trigger Siamese deep segmentation for sub-hectare alerts.",
    icon: Cpu,
  },
  {
    step: "04",
    title: "Compare & Inspect",
    description:
      "Swipe before/after satellite scenes, toggle GIS layers, and drill into transition matrices & hotspots.",
    icon: SplitSquareHorizontal,
  },
  {
    step: "05",
    title: "Validate & Export Report",
    description:
      "Review precision/IoU validation scores and export policy-ready PDF and CSV environmental briefs.",
    icon: FileCheck2,
  },
];

export function HowItWorksSection() {
  return (
    <section className="border-t border-[#203047]/80 bg-[#0B1220]/70 py-20">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mb-12 max-w-2xl">
          <p className="text-xs font-semibold tracking-widest text-[#00C8FF] uppercase">
            Operational Workflow
          </p>
          <h2 className="mt-2 text-3xl font-bold tracking-tight text-white sm:text-4xl">
            How TerraLens AI Works
          </h2>
          <p className="mt-3 text-sm text-slate-400">
            Five streamlined stages from raw orbital imagery to verifiable
            decision intelligence.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
          {STEPS.map((item, idx) => {
            const Icon = item.icon;
            return (
              <motion.div
                key={item.step}
                initial={{ opacity: 0, y: 16 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true, amount: 0.2 }}
                transition={{ duration: 0.4, delay: idx * 0.07 }}
                className="relative flex flex-col justify-between rounded-2xl border border-[#203047] bg-[#111C2E]/80 p-5 transition-colors hover:border-[#00E5A0]/45"
              >
                <div>
                  <div className="mb-4 flex items-center justify-between">
                    <span className="font-mono text-xs font-bold text-[#00E5A0]">
                      STEP {item.step}
                    </span>
                    <div className="flex size-8 items-center justify-center rounded-lg border border-[#203047] bg-[#060B14] text-[#00C8FF]">
                      <Icon className="size-4" />
                    </div>
                  </div>
                  <h3 className="text-sm font-semibold text-white">
                    {item.title}
                  </h3>
                  <p className="mt-2 text-xs leading-relaxed text-slate-400">
                    {item.description}
                  </p>
                </div>
                <div className="mt-4 h-0.5 w-10 rounded-full bg-[#00E5A0]/40" />
              </motion.div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
