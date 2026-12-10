import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig({
  plugins: [
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    tailwindcss(),
    VitePWA({
      registerType: "autoUpdate",
      includeAssets: ["logo.svg", "apple-touch-icon.png", "icon-192.png", "icon-512.png"],
      manifest: {
        name: "Módulo 7.5",
        short_name: "Módulo 7.5",
        description:
          "Aplicación Web Progresiva móvil y local-first para estudiantes de Módulo 7 (UCAB).",
        start_url: "/",
        scope: "/",
        display: "standalone",
        orientation: "portrait",
        background_color: "#0f141a",
        theme_color: "#0f141a",
        lang: "es",
        icons: [
          {
            src: "/icon-192.png",
            sizes: "192x192",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/icon-512.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "any",
          },
          {
            src: "/icon-512-maskable.png",
            sizes: "512x512",
            type: "image/png",
            purpose: "maskable",
          },
        ],
      },
      workbox: {
        importScripts: ["/push-sw.js"],
        globPatterns: ["**/*.{js,mjs,css,html,ico,png,svg,ttf,woff2}"],
        globIgnores: ["**/DocumentFileViewer-*", "**/pdf.worker*"],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        navigateFallback: "/index.html",
        navigateFallbackDenylist: [/^\/assets\//],
        runtimeCaching: [
          {
            urlPattern:
              /\/assets\/(?:DocumentFileViewer-|pdf\.worker)[^?#]*\.(?:js|mjs|css)(?:\?.*)?$/,
            handler: "CacheFirst",
            options: {
              cacheName: "document-viewer-assets-v2",
              expiration: {
                maxEntries: 10,
                maxAgeSeconds: 60 * 60 * 24 * 30,
              },
              cacheableResponse: {
                statuses: [200],
              },
              plugins: [
                {
                  cacheWillUpdate: async ({ response }) => {
                    if (!response || response.status !== 200) {
                      return null;
                    }
                    const contentType = response.headers.get("content-type")?.toLowerCase() ?? "";
                    if (
                      contentType.includes("javascript") ||
                      contentType.includes("ecmascript") ||
                      contentType.includes("text/css")
                    ) {
                      return response;
                    }
                    return null;
                  },
                },
              ],
            },
          },
        ],
      },
    }),
  ],
  server: {
    port: 5173,
  },
});
