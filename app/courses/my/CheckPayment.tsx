"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button } from "@/app/courses/_components/ui";

/** T2: "I paid but don't see my course" → re-runs the reconciliation on reload. */
export function CheckPayment() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant="ghost"
      size="sm"
      className="text-xs text-ink/62"
      busy={busy}
      onClick={() => {
        setBusy(true);
        router.refresh();
        setTimeout(() => setBusy(false), 2500);
      }}
    >
      Paid but don&apos;t see a course? <span className="text-[#8a6238] underline-offset-4 hover:underline">Refresh</span>
    </Button>
  );
}
