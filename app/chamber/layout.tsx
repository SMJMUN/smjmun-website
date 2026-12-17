import type { Metadata, Viewport } from "next";
import "./dais.css";
import { Toaster } from "./_components/ui";

export const metadata: Metadata = {
  title: { default: "SMJMUN Chamber — run your committee", template: "%s · SMJMUN Chamber" },
  description: "SMJMUN's live committee console: roll call, speakers' lists, motions, documents, voting and scoring in one session.",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#160809" };

export default function DaisLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="dais min-h-[100dvh]">
      {children}
      <Toaster />
    </div>
  );
}
