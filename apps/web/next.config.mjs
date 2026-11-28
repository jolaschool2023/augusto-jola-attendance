/** @type {import('next').NextConfig} */
// Hostnames (without scheme or port) allowed to use the dev server from the LAN.
// Override with WEB_ALLOWED_DEV_ORIGINS if the school uses a different subnet.
const allowedDevOrigins = (
  process.env.WEB_ALLOWED_DEV_ORIGINS ?? 'localhost,127.0.0.1,192.168.88.36'
)
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

const nextConfig = {
  output: 'standalone',
  reactStrictMode: true,
  poweredByHeader: false,
  allowedDevOrigins,
  experimental: {
    serverActions: {
      bodySizeLimit: '8mb',
    },
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          {
            key: 'Permissions-Policy',
            value: 'camera=(self), microphone=(), geolocation=(), payment=()',
          },
        ],
      },
    ];
  },
};

export default nextConfig;
