import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  base: "/",
  build: {
    outDir: "dist",
    rollupOptions: {
      output: {
        // Long-lived vendor chunks: app deploys stop invalidating the whole
        // cache, and no single chunk trips the 500 kB warning.
        manualChunks(id) {
          if (!id.includes("node_modules")) return undefined;
          if (id.includes("node_modules/gsap")) return "gsap";
          if (id.includes("node_modules/motion") || id.includes("framer-motion")) return "motion";
          if (id.includes("node_modules/react")) return "react";
          return "vendor";
        },
      },
    },
  },
  test: {
    // The npm package under packages/ has its own node:test suite, and the
    // installed agent skills under .agents/ ship their own tests and tools.
    exclude: ["node_modules/**", "docs/node_modules/**", "dist/**", "packages/**", ".agents/**"],
  },
});