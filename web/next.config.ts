import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  distDir: process.env.ECOBOX_NEXT_DIST_DIR ?? ".next",
  cacheComponents: true,
  partialPrefetching: true,
  // Browser talks to one origin; Next forwards /api to NestJS. Keeps the Basic-auth login shared by page and API.
  rewrites: async () => [
    { source: "/api/:path*", destination: `${process.env.API_URL ?? "http://127.0.0.1:3001"}/api/:path*` },
  ],
};

export default nextConfig;
