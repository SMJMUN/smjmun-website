"use client";

import { usePathname } from "next/navigation";
import Footer from "@/app/components/Footer";
import ScrollToTop from "./ScrollToTop";
import SmoothScroll from "./SmoothScroll";

export default function LayoutWrapper({
  children,
  header,
  globalChat,
}: {
  children: React.ReactNode;
  header: React.ReactNode;
  globalChat?: React.ReactNode;
}) {
  const pathname = usePathname();

  const isStudio = pathname.startsWith("/studio");
  // SMJMUN Live Command is an operational app with its own shell.
  const isLiveCommand = pathname === "/session" || pathname.startsWith("/session/");
  // SMJMUN Courses has its own shell too (the player must not sit under the
  // fluid cursor / smooth-scroll layers).
  const isCourses = pathname === "/courses" || pathname.startsWith("/courses/");
  // SMJMUN Chamber (committee chairing console, formerly /dais) is a full-screen app as well.
  const isDais = pathname === "/chamber" || pathname.startsWith("/chamber/") || pathname === "/dais" || pathname.startsWith("/dais/");

  return (
    <>
      {!isStudio && !isLiveCommand && !isCourses && !isDais && (
        <>
          <SmoothScroll />
          <ScrollToTop />
          {globalChat}
          {header}
        </>
      )}
      {children}
    </>
  );
}