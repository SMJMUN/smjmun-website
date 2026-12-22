import type { NextConfig } from "next";
import withBundleAnalyzer from '@next/bundle-analyzer';

const nextConfig: NextConfig = {
  serverExternalPackages: [
    "@prisma/client",
    "@prisma/adapter-pg",
    "pg",
    "expresscheckout-nodejs",
  ],
  // The HDFC/Juspay SDK reads <cwd>/package.json while it is being imported and
  // throws if the file is missing, so it must ship with every serverless function.
  outputFileTracingIncludes: {
    "/*": ["./package.json"],
  },
  images: {
    // AVIF first (~30-50% smaller than WebP for photos), WebP fallback.
    formats: ["image/avif", "image/webp"],
    minimumCacheTTL: 60 * 60 * 24 * 30,
    qualities: [25, 50, 75, 80, 85, 100],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "cdn.sanity.io",
        pathname: "/images/**",
      },
    ],
  },
  // SMJMUN Chamber used to live at /dais; keep old session links and QR codes working.
  async redirects() {
    return [
      { source: "/dais", destination: "/chamber", permanent: false },
      { source: "/dais/:path*", destination: "/chamber/:path*", permanent: false },
    ];
  },
  experimental: {
    optimizePackageImports: [
      "react-icons",
      "lodash-es",
      "date-fns",
      "lucide-react"
    ],
  },
};

const analyzer = withBundleAnalyzer({
  enabled: process.env.ANALYZE === 'true',
});

export default analyzer(nextConfig);