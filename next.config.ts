import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["adm-zip", "@babel/parser", "@babel/traverse"],
  experimental: {
    proxyClientMaxBodySize: "60mb",
  },
};

export default nextConfig;
