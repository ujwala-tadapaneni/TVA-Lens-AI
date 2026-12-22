import { AppHeader } from "@/components/layout/AppHeader";
import { ValidationView } from "@/components/validation/ValidationView";

export default function ValidationPage() {
  return (
    <div className="flex min-h-screen flex-col bg-[#060B14]">
      <AppHeader />
      <main className="flex-1">
        <ValidationView />
      </main>
    </div>
  );
}
