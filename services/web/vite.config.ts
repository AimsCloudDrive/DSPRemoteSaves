import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";

// 生产后端已由内网 Caddy(9999) 同源反代；本地开发代理默认走 9999，可用 VITE_API_TARGET 覆盖
const apiTarget = process.env.VITE_API_TARGET || "http://192.168.0.101:9999";

export default defineConfig({
  plugins: [vue()],
  server: {
    port: 5173,
    proxy: {
      // 本地开发：前端 5173，代理到内网 Caddy 9999（与生产同源形态一致）
      "/dsp.saves/api": {
        target: apiTarget,
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: "dist",
    sourcemap: false,
    chunkSizeWarningLimit: 1200,
  },
});
