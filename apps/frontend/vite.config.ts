import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import svgr from 'vite-plugin-svgr';
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig(({ command, mode }) => ({
  // Production is served behind the same-origin /api and /auth proxy.
  // Never bake a developer's .env.local localhost URL into a public release.
  define: command === 'build' && mode === 'production'
    ? { 'import.meta.env.VITE_BACKEND_URL': JSON.stringify('') }
    : undefined,
  plugins: [
    react(),
    svgr(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: [
        "icons/favicon-32.png",
        "icons/apple-touch-icon.png"
      ],
      manifest: false, // потому что мы уже положили manifest.webmanifest в public
      workbox: {
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [
          /^\/(privacy|terms|support|account-deletion)(\/|$)/,
          /^\/auth\//,
          /^\/api\//,
          /^\/socket\.io\//,
          /^\/pub\//,
          /\/.*\.(mp4|webm|mp3)$/i,
        ],
      }
    })
  ],
  server: {
    port: 5173,
  },
}));
