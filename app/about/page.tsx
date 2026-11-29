import type { Metadata } from "next";
import AboutView from "./AboutView";

export const metadata: Metadata = {
  title: "About Us | SMJMUN",
  description: "Learn about Shri Seth Mangilalji Sahu Model United Nations, our mission, and our pillars for building future global leaders.",
  alternates: {
    canonical: "https://smjmun.com/about",
  },
  openGraph: {
    title: "About Us | SMJMUN",
    description: "Learn about Shri Seth Mangilalji Sahu Model United Nations, our mission, and our pillars.",
    url: "https://smjmun.com/about",
  },
};

export default function AboutPage() {
  return <AboutView />;
}
