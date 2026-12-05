// Builds the Chrome extension into extension/dist: the five pages, the service worker,
// then (second pass, see build:ext) the content script as one classic script.
import { defineConfig } from "vite";
import { resolve } from "node:path";
import { copyFileSync, cpSync, mkdirSync } from "node:fs";

const r = (p: string) => resolve(import.meta.dirname, p);
const out = r("extension/dist");
const content = process.env.PIP_PART === "content";

export default defineConfig({
  publicDir: content ? false : "public",
  build: {
    outDir: out,
    emptyOutDir: !content,
    target: "chrome120",
    modulePreload: { polyfill: false },
    ...(content
      ? { lib: { entry: r("extension/src/content.ts"), formats: ["iife"], name: "pipContent", fileName: () => "content.js" } }
      : {
          rollupOptions: {
            input: { pip: r("pip.html"), tab: r("tab.html"), ask: r("ask.html"), snip: r("snip.html"), onboard: r("onboard.html"), background: r("extension/src/background.ts") },
            output: { entryFileNames: (c) => (c.name === "background" ? "background.js" : "assets/[name]-[hash].js") },
          },
        }),
  },
  plugins: [
    {
      name: "pip-extension-files",
      closeBundle() {
        if (content) return;
        copyFileSync(r("extension/manifest.json"), `${out}/manifest.json`);
        mkdirSync(`${out}/icons`, { recursive: true });
        cpSync(r("extension/icons"), `${out}/icons`, { recursive: true });
      },
    },
  ],
});
