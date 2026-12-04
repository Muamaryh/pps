import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { importUrlToCatbox } from "./netlify/functions/import-to-catbox.mjs";

function localCatboxDevPlugin() {
  return {
    name: "local-catbox-dev-endpoint",
    configureServer(server) {
      server.middlewares.use("/.netlify/functions/import-to-catbox", async (req, res) => {
        if (req.method === "OPTIONS") {
          res.statusCode = 204;
          res.end();
          return;
        }
        if (req.method !== "POST") {
          res.statusCode = 405;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(JSON.stringify({ ok: false, error: "Method not allowed." }));
          return;
        }
        try {
          const chunks = [];
          for await (const chunk of req) chunks.push(chunk);
          const body = JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}");
          const result = await importUrlToCatbox(body?.url);
          if (result.ok && result.fallbackBinary && result.binaryData) {
            res.statusCode = 200;
            res.setHeader("Content-Type", result.mimeType || "image/png");
            res.setHeader("X-PPS-Import-Mode", "fallback-binary");
            res.end(Buffer.from(result.binaryData));
            return;
          }
          res.statusCode = result.ok ? 200 : result.status || 500;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(JSON.stringify(result));
        } catch (err) {
          res.statusCode = 500;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(JSON.stringify({ ok: false, error: err?.message || "Internal server error." }));
        }
      });
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), localCatboxDevPlugin()],
  server: {
    port: 5174,
    proxy: {
      "/cdn-catbox": {
        target: "https://files.catbox.moe",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/cdn-catbox/, ""),
      },
    },
  },
  build: {
    target: "es2020",
    cssCodeSplit: true,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            {
              name: "react-vendor",
              test: /[\\/]node_modules[\\/](react|react-dom|scheduler)[\\/]/,
              priority: 30,
            },
            {
              name: "firebase-vendor",
              test: /[\\/]node_modules[\\/](firebase|@firebase)[\\/]/,
              priority: 25,
            },
            {
              name: "icons-vendor",
              test: /[\\/]node_modules[\\/]lucide-react[\\/]/,
              priority: 20,
            },
          ],
        },
      },
    },
  },
});
