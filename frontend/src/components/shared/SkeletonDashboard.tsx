import { cn } from "@/lib/utils";

export function ShimmerBlock({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        "shimmer-surface rounded-xl border border-[#203047]/70",
        className
      )}
    />
  );
}

export function SkeletonDashboard() {
  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        {Array.from({ length: 6 }).map((_, idx) => (
          <ShimmerBlock key={idx} className="h-28 w-full" />
        ))}
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <ShimmerBlock className="h-80 lg:col-span-5" />
        <ShimmerBlock className="h-80 lg:col-span-7" />
      </div>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <ShimmerBlock className="h-80 lg:col-span-6" />
        <ShimmerBlock className="h-80 lg:col-span-6" />
      </div>
    </div>
  );
}
