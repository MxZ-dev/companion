import { defineConfig } from "vite";
import { resolve } from "node:path";

const host = process.env.TAURI_DEV_HOST;
const page = (n: string) => resolve(import.meta.dirname, `${n}.html`);

export default defineConfig({
  clearScreen: false,
  build: {
    target: "es2022",
    rollupOptions: {
      input: { pip: page("pip"), tab: page("tab"), ask: page("ask"), snip: page("snip"), onboard: page("onboard") },
    },
  },
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 1421 } : undefined,
    watch: { ignored: ["**/src-tauri/**"] },
  },
  test: { include: ["src/**/*.test.ts"] },
});
