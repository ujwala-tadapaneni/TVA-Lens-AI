import type { NextConfig } from "next";

// Keep laptop development direct. On Vercel the browser uses its own origin
// so the first request doesn't require a cross-origin preflight on a sleeping API.
const backend = process.env.NEXT_PUBLIC_API_URL?.trim().replace(/\/+$/, "");
const proxy = process.env.VERCEL === "1" && Boolean(backend?.startsWith("https://"));

const nextConfig: NextConfig = {
  env: { TVA_PROXY_ENABLED: proxy ? "1" : "0" },
  async rewrites() {
    if (!proxy) return [];
    return [
      { source: "/healthz", destination: `${backend}/healthz` },
      { source: "/api/:path*", destination: `${backend}/api/:path*` },
      { source: "/outputs/:path*", destination: `${backend}/outputs/:path*` },
    ];
  },
  cacheComponents: true,
  partialPrefetching: true,
  images: {
    dangerouslyAllowSVG: true,
    unoptimized: true,
  },
  turbopack: {
    root: __dirname,
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
