import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: 'standalone',
  poweredByHeader: false,
  images: {
    remotePatterns: [
      // Dev-only: the local backend serves media on :4000. Production builds
      // must not proxy images from localhost (SSRF surface).
      ...(process.env.NODE_ENV !== 'production'
        ? [
            {
              protocol: "http" as const,
              hostname: "localhost",
              port: "4000",
              pathname: "/media/**",
            },
          ]
        : []),
    ],
  },
};

export default nextConfig;
