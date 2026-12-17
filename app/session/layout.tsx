import type { Metadata } from "next";
import { currentAccess } from "@/lib/live-command/access";
import { SessionHeader } from "./_components/SessionHeader";
import { Toaster } from "./_components/ui";

export const metadata: Metadata = {
  title: { default: "SMJMUN Live Command", template: "%s · SMJMUN Live Command" },
  description: "SMJMUN conference operations platform.",
  robots: { index: false, follow: false },
};

export const dynamic = "force-dynamic";

export default async function SessionLayout({ children }: { children: React.ReactNode }) {
  const user = (await currentAccess())?.user ?? null;
  return (
    <div className="min-h-screen bg-[#0A0A0A] text-white">
      <SessionHeader email={user?.email ?? null} />
      <main className="mx-auto w-full max-w-[1400px] px-4 pb-24 pt-6 sm:px-6 lg:px-8">{children}</main>
      <Toaster />
    </div>
  );
}
