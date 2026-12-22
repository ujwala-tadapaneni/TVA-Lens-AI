import { cn } from "@/lib/utils";

interface BrandLogoProps {
  className?: string;
}

export function BrandLogo({ className }: BrandLogoProps) {
  return (
    <div
      className={cn(
        "relative flex size-9 items-center justify-center rounded-xl border border-[#00E5A0]/35 bg-[#0B1220] shadow-[0_0_20px_rgba(0,229,160,0.18)]",
        className
      )}
    >
      <svg
        viewBox="0 0 32 32"
        className="size-5"
        fill="none"
        aria-hidden="true"
      >
        <circle
          cx="16"
          cy="16"
          r="10"
          stroke="#00C8FF"
          strokeWidth="1.5"
          strokeDasharray="3 2"
        />
        <circle cx="16" cy="16" r="5.5" stroke="#00E5A0" strokeWidth="1.75" />
        <circle cx="16" cy="16" r="2" fill="#00E5A0" />
        <path
          d="M16 2V6M16 26V30M2 16H6M26 16H30"
          stroke="#00C8FF"
          strokeWidth="1.5"
          strokeLinecap="round"
        />
      </svg>
    </div>
  );
}
