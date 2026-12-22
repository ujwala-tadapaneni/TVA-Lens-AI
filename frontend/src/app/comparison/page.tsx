import { ComparisonWorkspace } from "@/components/analysis/ComparisonWorkspace";
import { AppHeader } from "@/components/layout/AppHeader";

export default function ComparisonPage() {
  return (
    <div className="flex min-h-screen flex-col bg-[#060B14]">
      <AppHeader />
      <main className="flex-1">
        <ComparisonWorkspace />
      </main>
    </div>
  );
}
