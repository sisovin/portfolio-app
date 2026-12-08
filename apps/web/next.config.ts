import type { NextConfig } from 'next';
const backend = process.env.API_ORIGIN || 'http://127.0.0.1:4000';
const config: NextConfig = {
  async rewrites() { return [{source:'/api/:path*',destination:`${backend}/api/:path*`}]; },
  async headers() { return [{source:'/:path*',headers:[{key:'X-Content-Type-Options',value:'nosniff'},{key:'X-Frame-Options',value:'DENY'},{key:'Referrer-Policy',value:'strict-origin-when-cross-origin'},{key:'Permissions-Policy',value:'camera=(), microphone=(), geolocation=()'}]}]; },
  poweredByHeader:false,
};
export default config;
