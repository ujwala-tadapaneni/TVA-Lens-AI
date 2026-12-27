export { cn } from "cn"

export function formatChangeArea(value: number, coverage?: number | null): string {
  if (coverage === 0 || !Number.isFinite(value)) return "Insufficient data";
  if (value > 0 && value < 0.01) return (value * 1e6).toLocaleString("en-US", { maximumFractionDigits: 2 }) + " m²";
  return Number(value.toFixed(4)) + " km²";
}
