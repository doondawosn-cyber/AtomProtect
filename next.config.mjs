/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  // The site moved from atomprotect.vercel.app to www.atomprotect.app. Old links (e.g. Work.ink
  // destination URLs returning players to /claim?token=...) still land on the old host, where the
  // player has no checkpoint progress or Discord sign-in (both are stored per domain). Send page
  // visits to the real domain, keeping the path and query (Next passes the query through).
  // /api/* is left alone on purpose: in-game loadstrings point at the old host and executors
  // don't reliably follow redirects (POSTs especially).
  async redirects() {
    return [
      {
        source: "/:path((?!api/|_next/).*)",
        has: [{ type: "host", value: "atomprotect.vercel.app" }],
        destination: "https://www.atomprotect.app/:path",
        permanent: false,
      },
    ];
  },
  // CORS is handled per-request in proxy.ts (allowlist) — no blanket wildcard here.
  // Baseline security headers for the dashboard and public pages.
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
  webpack: (config, { isServer, dev }) => {
    if (!isServer) {
      config.resolve.fallback = {
        ...config.resolve.fallback,
        fs: false,
        path: false,
        os: false,
        net: false,
        tls: false,
        child_process: false,
      };
    }
    // DEV ENVIRONMENT NOTE: webpack's persistent filesystem cache
    // (.next/cache/webpack/*.pack) can balloon to multiple GB per route
    // compile on this project and repeatedly filled a disk-space-constrained
    // dev machine (ENOSPC crashes during `next dev`/`next build`). Disabling
    // it trades some rebuild speed for not exhausting disk. If you're on a
    // machine with ample free disk, feel free to remove this override.
    // Also off for local production builds (the cache is ~450 MB and filled the drive again).
    // Kept on Vercel, where it speeds up deploys and disk isn't a concern.
    if (dev || !process.env.VERCEL) {
      config.cache = false;
    }
    return config;
  },
};

export default nextConfig;
