"use client";

import { LogOut, Menu, X } from "lucide-react";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/utils";
import { Avatar } from "./Avatar";
import { courseApi } from "./api";

type User = { email: string; name: string | null; avatarUrl: string | null };

export function CoursesHeader({ user, isAdmin }: { user: User | null; isAdmin: boolean }) {
  const pathname = usePathname();
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => !menuRef.current?.contains(e.target as Node) && setMenu(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [menu]);

  async function signOut() {
    setBusy(true);
    try {
      await courseApi("/api/courses/auth/logout", {});
    } finally {
      window.location.href = "/courses";
    }
  }

  const links = [
    { href: "/courses", label: "All courses", active: pathname === "/courses" },
    ...(user ? [{ href: "/courses/my", label: "My learning", active: pathname.startsWith("/courses/my") }] : []),
    ...(isAdmin ? [{ href: "/courses/admin", label: "Studio", active: pathname.startsWith("/courses/admin") }] : []),
  ];
  const display = user?.name?.trim() || user?.email || "";

  return (
    <header className="sticky top-0 z-50 border-b border-line bg-paper/80 backdrop-blur-xl">
      <div className="mx-auto flex h-16 max-w-[1400px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <div className="flex min-w-0 items-center gap-6">
          <Link href="/" aria-label="SMJMUN home" className="flex min-w-0 items-center gap-3">
            <span className="relative size-10 shrink-0 overflow-hidden rounded-full bg-white p-0.5 ring-2 ring-[#BB8B57]/25">
              <Image src="/images/SMJMUNLOGOFILE.png" alt="SMJMUN" fill sizes="40px" className="object-contain" />
            </span>
            <span className="min-w-0 leading-tight">
              <span data-wordmark className="block font-[family-name:var(--font-playfair)] text-[17px] font-bold text-ink">SMJMUN Courses</span>
              <span className="block bg-gradient-to-r from-[#a57541] to-[#83090E] bg-clip-text text-[10px] uppercase tracking-[0.28em] text-transparent">
                Model UN, mastered
              </span>
            </span>
          </Link>
          <nav className="hidden items-center gap-1 md:flex">
            {links.map((l) => (
              <Link
                key={l.href}
                href={l.href}
                className={cn(
                  "rounded-full px-3.5 py-1.5 text-sm transition",
                  l.active ? "bg-ink/[0.056] text-ink shadow-[inset_0_0_0_1px_rgba(187,139,87,0.25)]" : "text-ink/70 hover:text-ink"
                )}
              >
                {l.label}
              </Link>
            ))}
          </nav>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          <Link href="/" className="hidden text-xs text-ink/60 transition hover:text-ink lg:block">
            smjmun.com ↗
          </Link>
          {user ? (
            <div className="relative hidden md:block" ref={menuRef}>
              <button
                onClick={() => setMenu((m) => !m)}
                aria-haspopup="menu"
                aria-expanded={menu}
                className="flex items-center gap-2 rounded-full border border-line bg-ink/[0.021] py-1 pl-1 pr-3 text-xs text-ink/84 transition hover:border-[#BB8B57]/50"
              >
                <Avatar name={display} src={user.avatarUrl} size={28} />
                <span className="max-w-[160px] truncate">{display}</span>
              </button>
              {menu && (
                <div role="menu" className="absolute right-0 top-11 w-64 overflow-hidden rounded-[16px] border border-line bg-paper/95 p-1.5 shadow-2xl backdrop-blur">
                  <div className="flex items-center gap-3 px-3 py-2.5">
                    <Avatar name={display} src={user.avatarUrl} size={36} />
                    <div className="min-w-0">
                      {user.name && <div className="truncate text-sm font-medium text-ink">{user.name}</div>}
                      <div className="truncate text-xs text-ink/62">{user.email}</div>
                    </div>
                  </div>
                  <div className="my-1 h-px bg-ink/[0.042]" />
                  <button
                    onClick={signOut}
                    disabled={busy}
                    className="flex w-full items-center gap-2 rounded-[10px] px-3 py-2 text-left text-sm text-ink/80 transition hover:bg-ink/[0.042] hover:text-ink disabled:opacity-50"
                  >
                    <LogOut className="size-4" /> Sign out
                  </button>
                </div>
              )}
            </div>
          ) : (
            <Link
              href={`/courses/login?next=${encodeURIComponent(pathname)}`}
              className="rounded-full bg-gradient-to-r from-[#83090E] to-[#5a0609] px-4 py-1.5 text-xs font-medium text-white shadow-[0_8px_24px_-10px_rgba(131,9,14,0.9)] transition hover:brightness-110"
            >
              Sign in
            </Link>
          )}
          <button
            className="rounded-[10px] border border-line p-2 text-ink/76 md:hidden"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            aria-label="Menu"
          >
            {open ? <X className="size-4" /> : <Menu className="size-4" />}
          </button>
        </div>
      </div>
      {open && (
        <nav className="border-t border-line px-4 py-3 md:hidden">
          {user && (
            <div className="mb-2 flex items-center gap-3 px-3 py-2">
              <Avatar name={display} src={user.avatarUrl} size={32} />
              <span className="min-w-0 truncate text-sm text-ink/84">{display}</span>
            </div>
          )}
          {links.map((l) => (
            <Link key={l.href} href={l.href} onClick={() => setOpen(false)} className={cn("block rounded-[10px] px-3 py-2 text-sm", l.active ? "bg-ink/[0.042] text-ink" : "text-ink/76")}>
              {l.label}
            </Link>
          ))}
          {user && (
            <button onClick={signOut} disabled={busy} className="mt-1 flex w-full items-center gap-2 rounded-[10px] px-3 py-2 text-left text-sm text-ink/76">
              <LogOut className="size-4" /> Sign out
            </button>
          )}
        </nav>
      )}
    </header>
  );
}
