import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: 'standalone',
  turbopack: {
    root: process.cwd(),
  },
  compress: true,
  poweredByHeader: false,
  images: {
    formats: ['image/avif', 'image/webp'],
    deviceSizes: [320, 420, 768, 1024, 1200, 1920, 2560],
    imageSizes: [16, 32, 48, 64, 96, 128, 256, 384],
    minimumCacheTTL: 3600,
    remotePatterns: [
      // Local backends are dev-only — never allow them in production builds,
      // otherwise /_next/image becomes an SSRF probe into localhost services.
      ...(process.env.NODE_ENV !== 'production'
        ? [
            { protocol: "http" as const, hostname: "localhost" },
            { protocol: "https" as const, hostname: "localhost" },
            {
              protocol: "http" as const,
              hostname: "localhost",
              port: "4000",
              pathname: "/media/**",
            },
          ]
        : []),
      {
        protocol: "https",
        hostname: "img.youtube.com",
      },
    ],
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          // Baseline hardening headers — all safe for existing features.
          { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
          { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
          // CSP in report-only mode first: observe real-world violations before
          // enforcing. Legitimate origins: self, the API, Google sign-in +
          // Analytics, YouTube/Vimeo/Dailymotion embeds, fonts, blob:/data:
          // images used by previews.
          {
            key: 'Content-Security-Policy-Report-Only',
            value: [
              "default-src 'self'",
              "script-src 'self' 'unsafe-inline' 'unsafe-eval' https://www.googletagmanager.com https://accounts.google.com",
              "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
              "img-src 'self' data: blob: https:",
              "font-src 'self' https://fonts.gstatic.com data:",
              "connect-src 'self' https://api.oorumuravum.com https://*.oorumuravum.com http://localhost:3000 http://localhost:4000 ws://localhost:3000 wss://localhost:3000 https://accounts.google.com https://www.google-analytics.com https://*.google-analytics.com https://analytics.google.com https://*.analytics.google.com https://stats.g.doubleclick.net https://www.google.com",
              "frame-src 'self' https://www.youtube.com https://www.youtube-nocookie.com https://player.vimeo.com https://www.dailymotion.com https://accounts.google.com",
              "frame-ancestors 'self'",
              "object-src 'none'",
              "base-uri 'self'",
              "form-action 'self' https://accounts.google.com",
            ].join('; '),
          },
        ],
      },
      {
        // `/favicon.ico` is the convention-emitted tab icon and `/logo.png` is the
        // bundled fallback wordmark. Both are content-stable, so they may be held
        // for a day; the app-route icons (`/icon.svg`, `/apple-icon.png`) are
        // content-hashed by Next.js and are already immutable.
        source: '/:file(favicon.ico|logo.png)',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=86400' },
        ],
      },
      {
        source: '/:path*.svg',
        headers: [
          { key: 'Cache-Control', value: 'public, max-age=86400' },
        ],
      },
    ];
  },
};

export default nextConfig;
