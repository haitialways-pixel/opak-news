import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Static SPA → build to dist; Wrangler serves via assets.directory.
// The Worker in worker/index.ts handles the dynamic API and slide routes.
export default defineConfig({
  plugins: [
    react(),
    {
      name: "legal-pages-dev",
      configureServer(server) {
        server.middlewares.use((req, _res, next) => {
          const match = req.url?.match(/^\/(terms|privacy)\/?(\?.*)?$/);
          if (match) {
            req.url = "/" + match[1] + ".html" + (match[2] ?? "");
            (req as typeof req & { originalUrl?: string }).originalUrl = req.url;
          }
          next();
        });
      },
    },
  ],
});
