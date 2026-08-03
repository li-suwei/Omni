import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";

const host = process.env.TAURI_DEV_HOST;

export default defineConfig(async () => ({
  plugins: [react()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  // hls.js / flv.js 必须由 esbuild 预打包成标准 ESM（export default），
  // 否则 flv.js 的 UMD 在 Vite 临时 CJS 转换下 default 导出形状不稳定，
  // 运行时 import() 拿不到 isSupported/createPlayer，FLV/RTMP 播放失败。
  optimizeDeps: {
    include: ["hls.js", "flv.js"],
  },
  // Vite options tailored for Tauri development
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || "localhost",
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
}));
