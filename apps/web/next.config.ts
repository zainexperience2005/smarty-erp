import type { NextConfig } from "next";

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "Referrer-Policy", value: "same-origin" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" },
];

const nextConfig: NextConfig = {
  experimental: {
    agentFeedback: true,
  },
  poweredByHeader: false,
  cacheComponents: true,
  partialPrefetching: true,
  reactCompiler: true,
  serverExternalPackages: ["pg", "pdfkit", "pdfjs-dist", "@napi-rs/canvas"],
  // The invoice PDF reads the default logo from disk; serverless bundles do not include public/ otherwise.
  outputFileTracingIncludes: {
    "/api/agent": [
      "./node_modules/pdfjs-dist/legacy/build/pdf.worker.mjs",
      "./node_modules/pdfjs-dist/{cmaps,iccs,standard_fonts,wasm}/**",
      "./node_modules/@napi-rs/canvas-*/**",
    ],
    "/api/invoices/**": ["./public/brand/smarty-mark-256.png"],
    "/api/documents/**": ["./public/brand/smarty-mark-256.png"],
    "/api/statements/**": ["./public/brand/smarty-mark-256.png"],
    "/api/reports/**": ["./public/brand/smarty-mark-256.png"],
    // Creating a company applies the ERP migrations to its new schema.
    "/api/companies": ["./drizzle/**"],
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  // "/" → the signed-in home. Done here, before rendering (Next 16 docs › Redirecting), so the
  // root page never throws a redirect during instant-navigation validation. Temporary (307).
  async redirects() {
    return [
      { source: "/", destination: "/app/homepage", permanent: false },
      { source: "/app/auditlog", destination: "/app/settings/audit-log", permanent: true },
    ];
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
