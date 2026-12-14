import path from "node:path";

import type { NextConfig } from "next";

// 127.0.0.1 rather than localhost: Node tries IPv6 (::1) first, and uvicorn listens on IPv4.
const backendUrl = process.env.BACKEND_URL ?? "http://127.0.0.1:8001";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // The microphone is allowed for this site only (voice commands).
  { key: "Permissions-Policy", value: "camera=(), geolocation=(), microphone=(self)" },
];

const nextConfig: NextConfig = {
  output: "standalone",
  turbopack: { root: path.resolve(__dirname) },
  experimental: {
    // Voice commands can take a while on small servers (speech recognition);
    // don't cut the proxied request off at the default 30 seconds.
    proxyTimeout: 120_000,
  },
  // The browser talks to /api on the same origin, so the httpOnly session
  // cookie works without cross-site configuration.
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${backendUrl}/api/:path*` }];
  },
  async headers() {
    return [
      { source: "/:path*", headers: securityHeaders },
      { source: "/products/:file([^/]+\\.svg)", headers: [{ key: "Cache-Control", value: "public, max-age=86400" }] },
    ];
  },
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "res.cloudinary.com" },
    ],
  },
};

export default nextConfig;
