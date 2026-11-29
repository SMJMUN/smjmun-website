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
  // SMJMUN Courses has its own shell too (the player must not sit under the
  // fluid cursor / smooth-scroll layers).
  const isCourses = pathname === "/courses" || pathname.startsWith("/courses/");

  return (
    <>
      {!isStudio && !isCourses && (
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