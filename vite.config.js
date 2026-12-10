import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";
import uploadImageHandler from "./netlify/functions/upload-image.mjs";

function localImageUploadDevPlugin() {
  return {
    name: "local-image-upload-dev-endpoint",
    configureServer(server) {
      server.middlewares.use("/.netlify/functions/upload-image", async (req, res) => {
        try {
          const chunks = [];
          for await (const chunk of req) chunks.push(chunk);
          const rawBody = Buffer.concat(chunks);
          const headers = new Headers();
          for (const [k, v] of Object.entries(req.headers || {})) {
            if (typeof v === "string") headers.set(k, v);
            else if (Array.isArray(v)) headers.set(k, v.join(", "));
          }
          const webReq = new Request("http://localhost/.netlify/functions/upload-image", {
            method: req.method || "GET",
            headers,
            body: req.method === "GET" || req.method === "HEAD" || req.method === "OPTIONS" ? undefined : rawBody,
          });
          const webResp = await uploadImageHandler(webReq);
          res.statusCode = webResp.status;
          webResp.headers.forEach((value, key) => {
            res.setHeader(key, value);
          });
          const outBuf = Buffer.from(await webResp.arrayBuffer());
          res.end(outBuf);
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
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  for (const key of [
    "CLOUDINARY_URL",
    "CLOUDINARY_CLOUD_NAME",
    "CLOUDINARY_API_KEY",
    "CLOUDINARY_API_SECRET",
    "IMGBB_API_KEY",
  ]) {
    if (env[key] && !process.env[key]) {
      process.env[key] = env[key];
    }
  }
  return {
    plugins: [react(), localImageUploadDevPlugin()],
    server: {
      port: 5174,
      proxy: {
        "/cdn-ibb": {
          target: "https://i.ibb.co",
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/cdn-ibb/, ""),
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
  };
});
