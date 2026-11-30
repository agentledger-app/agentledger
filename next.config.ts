import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every page reads the SQLite ledger. Skip the static cache-component shell.
  cacheComponents: false,
  serverExternalPackages: ["pdfkit", "pg"],
};

export default nextConfig;
