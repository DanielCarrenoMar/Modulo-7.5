import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import babel from "@rolldown/plugin-babel";
import tailwindcss from "@tailwindcss/vite";
import react, { reactCompilerPreset } from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { VitePWA } from "vite-plugin-pwa";

const DOC_VIEWER_WORKER_PREFIX = "data:text/javascript;base64,";
const DOC_VIEWER_WORKER_PATTERN = /=\s*"data:text\/javascript;base64,([A-Za-z0-9+/=]+)"/;

/**
 * Extracts @iamjariwala/react-doc-viewer's inline base64 pdf.worker into a
 * same-origin hashed asset so strict CSP (`script-src 'self'`, `worker-src 'self' blob:`)
 * allows PDF rendering in production.
 */
function externalizeDocViewerPdfWorker(): Plugin {
  let isBuild = false;

  return {
    name: "externalize-doc-viewer-pdf-worker",
    configResolved(config) {
      isBuild = config.command === "build";
    },
    transform(code, id) {
      if (
        !isBuild ||
        !id.includes("@iamjariwala/react-doc-viewer") ||
        !code.includes(DOC_VIEWER_WORKER_PREFIX)
      ) {
        return null;
      }

      const match = code.match(DOC_VIEWER_WORKER_PATTERN);
      if (!match?.[1]) {
        return null;
      }

      const decoded = Buffer.from(match[1], "base64");
      const hash = createHash("sha256").update(decoded).digest("hex").slice(0, 8);
      const fileName = `assets/pdf.worker.docviewer-${hash}.mjs`;

      this.emitFile({
        type: "asset",
        fileName,
        source: decoded,
      });

      return {
        code: code.replace(match[0], `= "/${fileName}"`),
        map: null,
      };
    },
  };
}

export default defineConfig({
  plugins: [
    externalizeDocViewerPdfWorker(),
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    tailwindcss(),
    VitePWA({
      strategies: "injectManifest",
      srcDir: "src",
      filename: "sw.ts",
      registerType: "autoUpdate",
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
      injectManifest: {
        globPatterns: ["**/*.{js,mjs,css,html,ico,png,svg,ttf,woff2}"],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        manifestTransforms: [
          (entries) => {
            const headersPath = resolve(import.meta.dirname, "public/_headers");
            const headersHash = createHash("sha256")
              .update(readFileSync(headersPath))
              .digest("hex")
              .slice(0, 8);
            const manifest = entries.map((entry) =>
              entry.url === "index.html" || entry.url === "/index.html"
                ? {
                    ...entry,
                    revision: entry.revision ? `${entry.revision}-${headersHash}` : headersHash,
                  }
                : entry,
            );
            return { manifest, warnings: [] };
          },
        ],
      },
    }),
  ],
  server: {
    port: 5173,
  },
});
