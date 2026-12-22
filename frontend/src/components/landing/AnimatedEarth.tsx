"use client";

import { motion } from "framer-motion";

export function AnimatedEarth() {
  return (
    <div
      className="pointer-events-none relative flex items-center justify-center select-none"
      aria-hidden="true"
    >
      {/* Atmospheric Outer Glow */}
      <div className="absolute size-[360px] rounded-full bg-[radial-gradient(circle,rgba(0,200,255,0.22)_0%,rgba(0,229,160,0.08)_45%,transparent_72%)] blur-2xl sm:size-[480px]" />

      {/* Outer Orbital Ring */}
      <motion.div
        animate={{ rotate: 360 }}
        transition={{ duration: 48, repeat: Infinity, ease: "linear" }}
        className="absolute size-[320px] rounded-full border border-dashed border-[#00C8FF]/30 sm:size-[430px]"
      >
        <div className="absolute -top-1.5 left-1/2 flex size-3 -translate-x-1/2 items-center justify-center rounded-full bg-[#00C8FF] shadow-[0_0_16px_#00C8FF]" />
      </motion.div>

      {/* Secondary Tilted Scan Ring */}
      <motion.div
        animate={{ rotate: -360 }}
        transition={{ duration: 34, repeat: Infinity, ease: "linear" }}
        className="absolute size-[280px] rounded-full border border-[#00E5A0]/25 sm:size-[380px]"
      >
        <div className="absolute top-1/2 -right-1.5 size-2.5 -translate-y-1/2 rounded-full bg-[#00E5A0] shadow-[0_0_14px_#00E5A0]" />
      </motion.div>

      {/* Core Planet Sphere */}
      <div className="relative flex size-[240px] items-center justify-center overflow-hidden rounded-full border border-[#00C8FF]/40 bg-[radial-gradient(circle_at_30%_30%,#102a49_0%,#09182c_52%,#040811_100%)] shadow-[inset_-24px_-24px_60px_rgba(0,0,0,0.85),0_0_50px_rgba(0,200,255,0.2)] sm:size-[320px]">
        {/* Continents & Telemetry Grid SVG */}
        <motion.svg
          viewBox="0 0 320 320"
          className="size-full opacity-85"
          animate={{ x: [-16, 16, -16] }}
          transition={{ duration: 22, repeat: Infinity, ease: "easeInOut" }}
        >
          <defs>
            <linearGradient id="earthLand" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#00E5A0" stopOpacity="0.45" />
              <stop offset="100%" stopColor="#00C8FF" stopOpacity="0.22" />
            </linearGradient>
          </defs>
          {/* Latitude & Longitude Grid */}
          <g stroke="#203047" strokeWidth="1" fill="none">
            <ellipse cx="160" cy="160" rx="145" ry="50" />
            <ellipse cx="160" cy="160" rx="145" ry="102" />
            <ellipse cx="160" cy="160" rx="58" ry="145" />
            <ellipse cx="160" cy="160" rx="110" ry="145" />
            <line x1="15" y1="160" x2="305" y2="160" />
            <line x1="160" y1="15" x2="160" y2="305" />
          </g>
          {/* Stylized Landmasses */}
          <path
            d="M55,115 C75,85 118,76 142,96 C165,114 152,148 134,166 C116,184 82,196 68,175 C52,152 40,136 55,115 Z"
            fill="url(#earthLand)"
            stroke="#00E5A0"
            strokeOpacity="0.45"
          />
          <path
            d="M174,84 C208,74 252,92 262,126 C272,158 244,186 218,214 C196,238 178,202 168,174 C156,142 152,92 174,84 Z"
            fill="url(#earthLand)"
            stroke="#00C8FF"
            strokeOpacity="0.45"
          />
          <path
            d="M112,212 C136,198 168,208 176,234 C184,258 156,276 130,270 C106,264 94,224 112,212 Z"
            fill="url(#earthLand)"
            stroke="#00E5A0"
            strokeOpacity="0.35"
          />
          {/* Target AOI Pulse (Visakhapatnam) */}
          <circle cx="208" cy="154" r="4" fill="#00E5A0" />
          <circle
            cx="208"
            cy="154"
            r="11"
            fill="none"
            stroke="#00E5A0"
            strokeWidth="1.5"
            strokeOpacity="0.7"
          />
        </motion.svg>

        {/* Horizontal Satellite Scan Sweep */}
        <motion.div
          animate={{ y: [-140, 140, -140] }}
          transition={{ duration: 7, repeat: Infinity, ease: "easeInOut" }}
          className="absolute inset-x-0 h-0.5 bg-gradient-to-r from-transparent via-[#00E5A0]/80 to-transparent shadow-[0_0_16px_#00E5A0]"
        />
      </div>
    </div>
  );
}
