import type {NextConfig} from 'next';

const nextConfig: NextConfig = {
  distDir: process.env.JOINTWORK_NEXT_DIST_DIR || '.next',
  output: process.env.JOINTWORK_DOCKER_BUILD === '1' ? 'standalone' : undefined,
  serverExternalPackages: ['pg'],
  reactStrictMode: true,
  eslint: {
    ignoreDuringBuilds: true,
  },
  typescript: {
    ignoreBuildErrors: false,
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'picsum.photos',
        port: '',
        pathname: '/**',
      },
    ],
  },
  transpilePackages: ['motion'],
  experimental: {
    serverActions: {
      bodySizeLimit: '2gb',
    },
  },
  webpack: (config, {dev}) => {
    if (dev && process.env.DISABLE_HMR === 'true') {
      config.watchOptions = {
        ignored: /.*/,
      };
    }
    return config;
  },
};

export default nextConfig;
