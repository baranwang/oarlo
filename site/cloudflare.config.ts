// The website as an assets-only Worker: Workers Builds (the "oarlo" Worker, repo baranwang/oarlo,
// root directory "site") runs `npm run build` and `cf deploy ./dist`.
import { defineConfig } from "cf/config";

export default defineConfig({
  worker: {
    name: "oarlo",
    compatibilityDate: "2026-12-18",
    domains: ["oarlo.baran.wang"],
  },
});
