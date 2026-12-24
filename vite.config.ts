import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";

export default defineConfig({
  plugins: [react()],
  base: "./",
  resolve: {
    alias: {
      "@shared": path.resolve(__dirname, "./shared"),
    },
  },
  build: {
    outDir: "dist",
    rollupOptions: {
      input: {
        control: path.resolve(__dirname, "src/control/index.html"),
        output:  path.resolve(__dirname, "src/output/index.html"),
      },
    },
  },
  server: {
    port: 5173,
  },
});
