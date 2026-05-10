// H-2: security headers enforced at the Next.js layer so they survive even
// without the nginx security-headers snippet (local dev on :3000, a fresh
// install before nginx is wired up, or programmatic API access). The nginx
// snippet remains the production belt-and-braces; both include the same
// headers and the browser just picks one.
//
// CSP — v0.0.34: middleware.ts upgrades the script-src to a per-request
// nonce. The header below is the BASE policy; middleware substitutes
// `'unsafe-inline'` on script-src with `'nonce-<random>'` per response.
// style-src keeps 'unsafe-inline' because styled-jsx emits inline
// <style> tags without per-render nonces (rewriting that is a Next 17
// scope item).
//
// CSP_REPORT_ONLY=1 swaps to Content-Security-Policy-Report-Only.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
  "upgrade-insecure-requests",
].join('; ');

const CSP_HEADER_NAME =
  process.env.CSP_REPORT_ONLY === '1'
    ? 'Content-Security-Policy-Report-Only'
    : 'Content-Security-Policy';

const SECURITY_HEADERS = [
  { key: CSP_HEADER_NAME, value: CSP },
  { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
  { key: 'X-Frame-Options', value: 'DENY' },
  // Cross-origin isolation hardening (lightweight, no functional impact).
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'Cross-Origin-Resource-Policy', value: 'same-origin' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=()' },
];

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  reactStrictMode: true,
  poweredByHeader: false,
  experimental: {
    serverActions: {
      bodySizeLimit: '50mb',
    },
  },
  // SSH and Prisma are runtime-only; don't bundle them.
  // v0.0.53: also externalise the optional cloud-KMS providers. Customers
  // who use the env / file / Vault master-secret modes never have these
  // packages installed; without externalising, Turbopack 16 prints a
  // "Module not found: Can't resolve '@aws-sdk/client-kms'" warning on
  // every build. The lazy `await import(...)` in lib/master-secret.ts
  // catches the runtime error and routes to a clean operator-readable
  // message — the bundler warning was the only artefact.
  serverExternalPackages: [
    'node-ssh',
    'ssh2',
    '@prisma/client',
    'bcryptjs',
    '@aws-sdk/client-kms',
    '@google-cloud/kms',
  ],
  // Ask Next to include Prisma's generated client + native engines when tracing
  // files for the `output: 'standalone'` build. install.sh also copies these
  // as a belt-and-braces fallback.
  outputFileTracingIncludes: {
    '/**/*': [
      'node_modules/.prisma/client/**/*',
      'node_modules/@prisma/client/**/*',
    ],
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: SECURITY_HEADERS,
      },
    ];
  },
};

export default nextConfig;
