import { Metadata } from "next";
import Footer from "@/app/components/Footer";
import { GalleryService } from "@/lib/sanity/gallery/service";

import GalleryWallHero from "./components/GalleryWallHero";
import FeaturedGallery from "./components/FeaturedGallery";
import GalleryPageClient from "./components/GalleryPageClient";
import GalleryCTA from "./components/GalleryCTA";
import GalleryMasonry from "@/components/gallery/GalleryMasonry";

export const metadata: Metadata = {
  title: "Gallery | SMJMUN",
  description:
    "A visual archive of SMJMUN conferences — capturing moments of diplomacy, leadership, and global engagement from India's premier Model United Nations platform.",
  alternates: { canonical: "https://smjmun.com/gallery" },
  openGraph: {
    title: "Gallery | SMJMUN",
    description:
      "Capturing moments of diplomacy, leadership, and global engagement from SMJMUN conferences.",
    type: "website",
    url: "https://smjmun.com/gallery",
  },
  twitter: {
    card: "summary_large_image",
    title: "Gallery | SMJMUN",
    description: "Capturing moments of diplomacy, leadership, and global engagement.",
  },
};

import { JsonLd } from "@/components/seo/JsonLd";

export default async function GalleryPage() {
  const [galleries, featuredGallery] = await Promise.all([
    GalleryService.getGalleries(),
    GalleryService.getFeaturedGallery(),
  ]);

  const jsonLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "Home",
        item: "https://smjmun.com/",
      },
      {
        "@type": "ListItem",
        position: 2,
        name: "Gallery",
        item: "https://smjmun.com/gallery",
      },
    ],
  };

  return (
    <>
      <JsonLd data={jsonLd} />
      <main className="bg-[#0A0A0A]">
        <GalleryWallHero total={galleries.length} />

        <FeaturedGallery gallery={featuredGallery} />

        {featuredGallery?.images && featuredGallery.images.length > 0 && (
          <section className="border-t border-white/[0.06] bg-[#0A0A0A] py-20 md:py-24">
            <div className="mx-auto w-full max-w-[1440px] px-5 sm:px-8 lg:px-12">
              <div className="mb-12 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
                <div>
                  <p className="kicker" data-index="02">Moments from the archive</p>
                  <h2 className="display mt-5 text-[clamp(2rem,4.4vw,3.4rem)]">{featuredGallery.title}</h2>
                </div>
                <p className="text-sm text-[#7A7A7A]">Tap any photo for full screen. Use arrow keys or swipe.</p>
              </div>
              <GalleryMasonry images={featuredGallery.images} />
            </div>
          </section>
        )}

        <section id="collections" aria-labelledby="gallery-collections-heading" className="scroll-mt-24 border-t border-white/[0.06] bg-[#111111] pt-20 md:pt-28">
          <div className="mx-auto w-full max-w-[1280px] px-5 sm:px-8 lg:px-12">
            <p className="kicker" data-index="03">Collections</p>
            <h2 id="gallery-collections-heading" className="display mt-5 text-[clamp(2rem,4.4vw,3.4rem)]">
              Browse by <em>conference.</em>
            </h2>
          </div>
          <GalleryPageClient galleries={galleries} featuredGallery={featuredGallery} />
        </section>

        <GalleryCTA />
      </main>
      <Footer />
    </>
  );
}
