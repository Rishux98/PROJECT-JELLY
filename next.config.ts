import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // All pages read the signed-in user per request, so Cache Components/prerendering stay off.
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
