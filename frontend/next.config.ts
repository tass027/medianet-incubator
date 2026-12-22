import type { NextConfig } from "next";

const API_URL = (process.env.NEXT_PUBLIC_API_URL || 'http://localhost:5000').replace(/\/+$/, '');

const nextConfig: NextConfig = {
  async rewrites() {
    return [
      {
        source:      '/api/:path*',
        destination: `${API_URL}/api/:path*`,
      },
      {
        source:      '/auth/:path*',
        destination: `${API_URL}/auth/:path*`,
      },
      {
        source:      '/ai-scoring/:path*',
        destination: `${API_URL}/ai-scoring/:path*`,
      },
    ];
  },
};

export default nextConfig;