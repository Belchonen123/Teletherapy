import type { NextConfig } from "next";
import fs from "node:fs";
import path from "node:path";

const trimCanvasLocalPath = path.resolve(
  __dirname,
  "node_modules/trim-canvas/index.es6",
);
const trimCanvasParentPath = path.resolve(
  __dirname,
  "../../../node_modules/trim-canvas/index.es6",
);
const trimCanvasPath = fs.existsSync(trimCanvasLocalPath)
  ? trimCanvasLocalPath
  : trimCanvasParentPath;

const nextConfig: NextConfig = {
  outputFileTracingRoot: __dirname,
  // React 18 StrictMode double-invokes effects in dev. Daily.co's SDK keeps a
  // global singleton and throws "Duplicate DailyIframe instances are not
  // allowed" on the second mount before async destroy finishes. Production
  // builds don't strict-double-invoke, so this only affects local dev.
  reactStrictMode: false,
  typescript: {
    ignoreBuildErrors: true,
  },
  transpilePackages: ["react-signature-canvas", "trim-canvas"],
  images: {
    remotePatterns: [
      {
        protocol: "https",
        hostname: "*.convex.cloud",
        pathname: "/api/storage/**",
      },
    ],
  },
  webpack: (config) => {
    // trim-canvas ships only a UMD bundle whose default-export round-trip
    // breaks under Next's ESM interop ("trim_canvas... is not a function").
    // Alias to the package's index.es6 source which has a clean
    // `export default function trimCanvas(...)`.
    config.resolve.alias = {
      ...(config.resolve.alias as Record<string, string>),
      "trim-canvas$": trimCanvasPath,
    };
    return config;
  },
};

export default nextConfig;
