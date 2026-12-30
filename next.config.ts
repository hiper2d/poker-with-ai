import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Development only: the same machine under a second name has cookies of its own, so that two players
  // can sit at one local table (scripts/join-local.mjs).
  allowedDevOrigins: ['127.0.0.1'],
  // sharp (portrait sheets, lib/images) is a native module loaded with a dynamic import, which
  // the file tracer can miss; without this the Vercel function fails to load it at draw time.
  outputFileTracingIncludes: {
    '/*': ['./node_modules/sharp/**/*', './node_modules/@img/**/*'],
  },
};

export default nextConfig;
