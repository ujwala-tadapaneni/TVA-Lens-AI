"use client";

import { motion } from "framer-motion";
import {
  BarChart3,
  BrainCircuit,
  FileSpreadsheet,
  Layers,
  MapPin,
  Satellite,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const FEATURES = [
  {
    title: "Satellite Intelligence",
    description:
      "Ingests cloud-filtered Sentinel-2 L2A & Landsat-9 multispectral stacks with automated radiometric normalization.",
    icon: Satellite,
    accent: "text-[#00C8FF]",
    borderHover: "hover:border-[#00C8FF]/50",
    tag: "10m GSD",
  },
  {
    title: "Change Detection",
    description:
      "Bi-temporal Siamese Swin-U-Net segmentation isolates structural land transitions between any two target years.",
    icon: Layers,
    accent: "text-[#00E5A0]",
    borderHover: "hover:border-[#00E5A0]/50",
    tag: "Siamese AI",
  },
  {
    title: "Interactive Maps",
    description:
      "MapLibre GL vector workspace with Terra Draw polygons, rectangle AOIs, opacity sliders, and pixel-level inspection.",
    icon: MapPin,
    accent: "text-[#00C8FF]",
    borderHover: "hover:border-[#00C8FF]/50",
    tag: "MapLibre + Turf",
  },
  {
    title: "Environmental Analytics",
    description:
      "Quantifies vegetation loss, urban expansion, water contraction, transition matrices, and prioritized hotspot zones.",
    icon: BarChart3,
    accent: "text-[#00E5A0]",
    borderHover: "hover:border-[#00E5A0]/50",
    tag: "Spectral KPIs",
  },
  {
    title: "Explainable AI",
    description:
      "Transparent validation benchmarks (IoU, F1, Confusion Matrix) paired with a context-aware TerraLens AI Copilot.",
    icon: BrainCircuit,
    accent: "text-[#00C8FF]",
    borderHover: "hover:border-[#00C8FF]/50",
    tag: "XAI Telemetry",
  },
  {
    title: "Report Generation",
    description:
      "Export audit-ready environmental intelligence briefs as formatted Print/PDF reports or machine-readable CSV datasets.",
    icon: FileSpreadsheet,
    accent: "text-[#00E5A0]",
    borderHover: "hover:border-[#00E5A0]/50",
    tag: "PDF & CSV",
  },
];

export function FeaturesSection() {
  return (
    <section
      id="features"
      className="mx-auto max-w-7xl px-4 py-20 sm:px-6 lg:px-8"
    >
      <div className="mb-12 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="text-xs font-semibold tracking-widest text-[#00E5A0] uppercase">
            Platform Capabilities
          </p>
          <h2 className="mt-2 text-3xl font-bold tracking-tight text-white sm:text-4xl">
            End-to-End Geospatial Intelligence
          </h2>
        </div>
        <p className="max-w-md text-sm text-slate-400">
          Built for climate researchers, urban planners, and environmental agencies
          requiring precision earth observation workflows.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
        {FEATURES.map((feature, index) => {
          const Icon = feature.icon;
          return (
            <motion.div
              key={feature.title}
              initial={{ opacity: 0, y: 16 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, amount: 0.25 }}
              transition={{ duration: 0.4, delay: index * 0.06 }}
              whileHover={{ y: -4 }}
            >
              <Card
                className={`h-full border-[#203047] bg-[#111C2E]/85 transition-all ${feature.borderHover}`}
              >
                <CardHeader className="flex flex-row items-center justify-between pb-2">
                  <div className="flex size-10 items-center justify-center rounded-xl border border-[#203047] bg-[#0B1220]">
                    <Icon className={`size-5 ${feature.accent}`} />
                  </div>
                  <span className="rounded-full border border-[#203047] bg-[#060B14] px-2.5 py-0.5 font-mono text-[11px] text-slate-300">
                    {feature.tag}
                  </span>
                </CardHeader>
                <CardContent className="space-y-2 pt-2">
                  <CardTitle className="text-base font-semibold text-white">
                    {feature.title}
                  </CardTitle>
                  <p className="text-sm leading-relaxed text-slate-400">
                    {feature.description}
                  </p>
                </CardContent>
              </Card>
            </motion.div>
          );
        })}
      </div>
    </section>
  );
}
