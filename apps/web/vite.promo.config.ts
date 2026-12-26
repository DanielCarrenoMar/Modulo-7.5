import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";

const WEB_ROOT = resolve(import.meta.dirname);
const PROMO_ROOT = resolve(WEB_ROOT, "../../promo-video");
const INLINE_LOGO_DATA_URI = `data:image/svg+xml,${encodeURIComponent(
  readFileSync(resolve(WEB_ROOT, "public/logo.svg"), "utf8").replace(/\s+/g, " ").trim(),
)}`;

/**
 * Resolves bare package imports made from `promo-video/src/*` as if they were
 * imported from `apps/web/src/main.tsx`, reusing the workspace's exact deps
 * without adding a separate package.json in `promo-video/`.
 */
function resolvePromoFromWeb(): Plugin {
  const virtualImporter = resolve(WEB_ROOT, "src/main.tsx");
  return {
    name: "resolve-promo-from-web",
    async resolveId(source, importer, options) {
      if (
        !importer ||
        source.startsWith(".") ||
        source.startsWith("/") ||
        source.startsWith("\0") ||
        !importer.replace(/\\/g, "/").includes("/promo-video/")
      ) {
        return null;
      }
      return this.resolve(source, virtualImporter, { ...options, skipSelf: true });
    },
  };
}

function rewritePromoAssetUrls(): Plugin {
  return {
    name: "rewrite-promo-asset-urls",
    enforce: "post",
    generateBundle(_options, bundle) {
      for (const item of Object.values(bundle)) {
        if (item.type === "chunk" && item.fileName.endsWith(".js")) {
          // Inline /logo.svg as a data URI so Modulo7Logo's CSS mask works
          // identically in Hyperframes Studio preview, snapshots, and renders.
          item.code = item.code.replaceAll("url(/logo.svg)", `url("${INLINE_LOGO_DATA_URI}")`);
        }
        if (
          item.type === "asset" &&
          item.fileName.endsWith(".css") &&
          typeof item.source === "string"
        ) {
          item.source = item.source
            .replaceAll('url("/fonts/', 'url("../fonts/')
            .replaceAll("url('/fonts/", "url('../fonts/")
            .replaceAll("url(/fonts/", "url(../fonts/")
            // Strip CSS transitions from the compiled video bundle so all
            // motion stays 100% GSAP-driven and deterministic per frame.
            .replace(/transition(?:-(?:property|duration|timing-function|delay))?:[^;}]+;?/g, "");
        }
      }
    },
  };
}

export default defineConfig({
  root: WEB_ROOT,
  plugins: [resolvePromoFromWeb(), react(), tailwindcss(), rewritePromoAssetUrls()],
  define: {
    "process.env.NODE_ENV": JSON.stringify("production"),
  },
  resolve: {
    dedupe: ["react", "react-dom", "react-router"],
  },
  build: {
    outDir: resolve(PROMO_ROOT, "assets/real-ui"),
    emptyOutDir: true,
    cssCodeSplit: false,
    minify: true,
    sourcemap: false,
    lib: {
      entry: resolve(PROMO_ROOT, "src/index.tsx"),
      name: "M75PromoUI",
      formats: ["iife"],
      fileName: () => "real-ui.min.js",
      cssFileName: "real-ui",
    },
    rollupOptions: {
      output: {
        assetFileNames: (assetInfo) => {
          if (assetInfo.names.some((n) => n.endsWith(".css"))) {
            return "real-ui.css";
          }
          return "[name][extname]";
        },
      },
    },
  },
});
