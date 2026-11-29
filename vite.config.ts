import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      "/api": "http://localhost:8740",
      "^/audio/[^/]+/[^/]+/v[0-9]+/": "http://localhost:8740",
    },
  },
});
