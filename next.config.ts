import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  cacheComponents: true,
  partialPrefetching: true,
  // The dashboard and API read the CSV from disk at request time; make sure
  // it ships with those routes in standalone/serverless builds.
  outputFileTracingIncludes: {
    "/": ["./src/data/**/*"],
    "/api/analytics": ["./src/data/**/*"],
  },
};

export default nextConfig;
