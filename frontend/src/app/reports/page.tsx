import { AppHeader } from "@/components/layout/AppHeader";
import { ReportsView } from "@/components/reports/ReportsView";

export default function ReportsPage() {
  return (
    <div className="flex min-h-screen flex-col bg-[#060B14]">
      <AppHeader />
      <main className="flex-1">
        <ReportsView />
      </main>
    </div>
  );
}
