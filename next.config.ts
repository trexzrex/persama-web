import { withPayload } from "@payloadcms/next/withPayload";
import type { NextConfig } from "next";
import os from "node:os";
import path from "path";
import { fileURLToPath } from "url";

const __filename = fileURLToPath(import.meta.url);
const dirname = path.dirname(__filename);

// Development assets must also load when the fixture is opened from the same LAN.
const lanOrigins = Object.values(os.networkInterfaces()).flatMap(items => items ?? [])
  .filter(item => item.family === "IPv4" && !item.internal).map(item => item.address);

const nextConfig: NextConfig = {
  allowedDevOrigins: lanOrigins,
  async headers() {
    return ['/admin/pendaftaran-katalis', '/admin/impor-siswa', '/admin/kalender'].map(source => ({ source, headers: [
      { key: 'Cache-Control', value: 'private, no-store, max-age=0' },
      { key: 'X-Robots-Tag', value: 'noindex, nofollow' },
      { key: 'Referrer-Policy', value: 'same-origin' },
    ] }));
  },
  async redirects() {
    return [{ source: '/admin/kata-sandi-siswa', destination: '/admin/impor-siswa', permanent: false }];
  },
  experimental: {
    globalNotFound: true,
  },
  serverExternalPackages: ["onnxruntime-node", "sharp"],
  outputFileTracingIncludes: {
    "/api/hapus-latar": ["node_modules/onnxruntime-node/bin/napi-v6/linux/x64/**"],
  },
  outputFileTracingExcludes: {
    "/api/hapus-latar": [
      "node_modules/onnxruntime-node/bin/napi-v6/darwin/**",
      "node_modules/onnxruntime-node/bin/napi-v6/win32/**",
      "node_modules/onnxruntime-node/bin/napi-v6/linux/arm64/**",
    ],
  },
  images: {
    localPatterns: [
      {
        pathname: "/api/media/file/**",
      },
      {
        pathname: "/**",
      },
    ],
    remotePatterns: [
      {
        protocol: "https",
        hostname: "media.persama.my.id",
      },
    ],
  },
  webpack: (webpackConfig) => {
    webpackConfig.resolve.extensionAlias = {
      ".cjs": [".cts", ".cjs"],
      ".js": [".ts", ".tsx", ".js", ".jsx"],
      ".mjs": [".mts", ".mjs"],
    };

    return webpackConfig;
  },
  turbopack: {
    root: path.resolve(dirname),
  },
};

export default withPayload(nextConfig, { devBundleServerPackages: false });
