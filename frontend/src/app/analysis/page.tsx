import { AnalysisWorkspace } from "@/components/analysis/AnalysisWorkspace";
import { AppHeader } from "@/components/layout/AppHeader";

export default function AnalysisPage() {
  return (
    <div className="flex min-h-screen flex-col bg-[#060B14]">
      <AppHeader />
      <AnalysisWorkspace />
    </div>
  );
}
