import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import svgr from 'vite-plugin-svgr';
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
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
});
