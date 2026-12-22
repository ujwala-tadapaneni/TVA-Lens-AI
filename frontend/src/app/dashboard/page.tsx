import { DashboardView } from "@/components/dashboard/DashboardView";
import { AppHeader } from "@/components/layout/AppHeader";

export default function DashboardPage() {
  return (
    <div className="flex min-h-screen flex-col bg-[#060B14]">
      <AppHeader />
      <main className="flex-1">
        <DashboardView />
      </main>
    </div>
  );
}
