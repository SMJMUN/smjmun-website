"use client";

import React, { useState, useEffect } from "react";
import type { Conference } from "@/lib/sanity/conference/types";
import ConferenceCard from "./ConferenceCard";

export default function ConferenceTabs({ conferences }: { conferences: Conference[] }) {
  const [activeTab, setActiveTab] = useState<"upcoming" | "closing_soon" | "past">("upcoming");

  useEffect(() => {
    const hash = window.location.hash;
    if (hash === '#past' || hash === '#past-conferences') setActiveTab('past');
    else if (hash === '#closing-soon' || hash === '#closing_soon') setActiveTab('closing_soon');
    else if (hash === '#upcoming') setActiveTab('upcoming');

    const params = new URLSearchParams(window.location.search);
    const tab = params.get('tab');
    if (tab === 'past' || tab === 'closing_soon' || tab === 'upcoming') {
      setActiveTab(tab as "upcoming" | "closing_soon" | "past");
    }

    const handleHashChange = () => {
      const newHash = window.location.hash;
      if (newHash === '#past' || newHash === '#past-conferences') setActiveTab('past');
      else if (newHash === '#closing-soon' || newHash === '#closing_soon') setActiveTab('closing_soon');
      else if (newHash === '#upcoming') setActiveTab('upcoming');
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const upcoming = conferences.filter(c => c.status === "upcoming" || c.status === "live");
  const past = conferences.filter(c => c.status === "completed");
  
  const closingSoon = conferences.filter(c => {
    if (!c.registrationCloseDate || !c.registrationOpen) return false;
    const daysUntilClose = (new Date(c.registrationCloseDate).getTime() - new Date().getTime()) / (1000 * 3600 * 24);
    return daysUntilClose > 0 && daysUntilClose <= 14;
  });

  const TABS = [
    { id: "upcoming", label: "Upcoming", data: upcoming },
    { id: "closing_soon", label: "Closing soon", data: closingSoon },
    { id: "past", label: "Past", data: past },
  ] as const;

  const currentData = TABS.find(t => t.id === activeTab)?.data || upcoming;

  return (
    <section className="relative bg-[#0A0A0A] py-20 md:py-28">
      {/* Anchor targets for scrolling */}
      <div id="past-conferences" className="absolute -top-24" />
      <div id="upcoming" className="absolute -top-24" />

      <div className="mx-auto w-full max-w-[1280px] px-5 sm:px-8 lg:px-12">
        <div className="flex flex-col gap-8 md:flex-row md:items-end md:justify-between">
          <div>
            <p className="kicker" data-index="02">Explore all</p>
            <h2 className="display mt-5 text-[clamp(2rem,4.6vw,3.6rem)]">
              Every conference, <em>in one place.</em>
            </h2>
          </div>

          {/* Segmented tabs */}
          <div role="tablist" aria-label="Conference filter" className="flex w-full gap-1 overflow-x-auto rounded-full border border-white/[0.08] bg-[#111] p-1 md:w-auto">
            {TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.id)}
                  className={`flex shrink-0 items-center gap-2 whitespace-nowrap rounded-full px-5 py-2.5 text-[11px] font-semibold uppercase tracking-[0.14em] transition-colors duration-300 ${
                    active ? "bg-[#BB8B57] text-black" : "text-white/55 hover:text-white"
                  }`}
                >
                  {tab.label}
                  <span className={`rounded-full px-1.5 py-0.5 text-[10px] ${active ? "bg-black/15" : "bg-white/10"}`}>{tab.data.length}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div key={activeTab} className="site-rise mt-14 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3 lg:gap-8">
          {currentData.length > 0 ? (
            currentData.map((conf) => <ConferenceCard key={conf._id} conference={conf} />)
          ) : (
            <div className="col-span-full rounded-[20px] border border-dashed border-white/10 py-20 text-center">
              <p className="font-[family-name:var(--font-playfair)] text-2xl text-white">Nothing here yet.</p>
              <p className="mt-2 text-sm text-[#7A7A7A]">New dates are announced first on our Instagram and newsletter.</p>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
