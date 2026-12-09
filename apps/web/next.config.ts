import type { NextConfig } from 'next';

const isVercel = process.env.VERCEL === '1';
const configuredApiOrigin = process.env.API_ORIGIN;
if (isVercel && !configuredApiOrigin) {
  throw new Error('API_ORIGIN must be configured for every Vercel environment.');
}
const backendUrl = new URL(configuredApiOrigin || 'http://127.0.0.1:4000');
if (backendUrl.username || backendUrl.password || backendUrl.pathname !== '/' || backendUrl.search || backendUrl.hash) {
  throw new Error('API_ORIGIN must be an origin only, without credentials, path, query or fragment.');
}
if (isVercel && backendUrl.protocol !== 'https:') {
  throw new Error('API_ORIGIN must use HTTPS on Vercel.');
}
const backend = backendUrl.origin;

const config: NextConfig = {
  async rewrites() { return [{source:'/api/:path*',destination:`${backend}/api/:path*`}]; },
  async headers() { return [{source:'/:path*',headers:[{key:'X-Content-Type-Options',value:'nosniff'},{key:'X-Frame-Options',value:'DENY'},{key:'Referrer-Policy',value:'strict-origin-when-cross-origin'},{key:'Permissions-Policy',value:'camera=(), microphone=(), geolocation=()'}]}]; },
  poweredByHeader:false,
};
export default config;
