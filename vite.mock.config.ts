// DEV ONLY: the app in a plain browser with a stand-in for the Rust side (src/dev/tauri-mock.ts), for checking pages
// like Home without the Desk. `npx vite --config vite.mock.config.ts --port 1431`, covers from KATANA_MOCK_COVERS.
// (fs.strict off: this worktree's node_modules point into the main checkout.)
// For frame timing on production React: KATANA_MOCK_BUILD=<out dir> npx vite build --config vite.mock.config.ts
// (a separate out dir, never dist/), then serve that folder.
// The app's own vite.config.ts (tauri dev, npm run build) is untouched, so none of this reaches the real bundle.
import { defineConfig, mergeConfig, type Plugin } from "vite";
import fs from "node:fs";
import path from "node:path";
import base from "./vite.config.ts";

const covers = process.env.KATANA_MOCK_COVERS ?? "";
// one test EPUB that every mock .epub book opens (the reader on the mock), e.g. katana-test-r3/books/Sherlock renamed.zip
const epub = process.env.KATANA_MOCK_EPUB ?? "";
const buildOut = process.env.KATANA_MOCK_BUILD ?? "";

const mock: Plugin = {
  name: "katana-dev-mock",
  apply: (_c, env) => env.command === "serve" || !!buildOut,
  // in front of main.tsx (which Vite gives a ?t= stamp after a reload; a build must see it before bundling: "pre")
  transformIndexHtml: {
    order: buildOut ? "pre" : "post",
    handler: (html) => html.replace(/<script type="module" src="\/src\/main\.tsx[^"]*"><\/script>/, (m) => `<script type="module" src="/src/dev/tauri-mock.ts"></script>\n    ${m}`),
  },
  configureServer(server) {
    // a plain browser asks for /favicon.ico (the Desk's webview doesn't): answer it empty instead of a 404
    server.middlewares.use("/favicon.ico", (_req, res) => { res.statusCode = 204; res.end(); });
    server.middlewares.use("/__kmock/", (req, res) => {
      const name = decodeURIComponent((req.url ?? "").split("?")[0]).replace(/^\/+/, "");
      if (/\.epub$/i.test(name)) {
        if (!epub || !fs.existsSync(epub)) { res.statusCode = 404; res.end(); return; }
        res.setHeader("Content-Type", "application/epub+zip");
        fs.createReadStream(epub).pipe(res);
        return;
      }
      const file = path.resolve(covers, path.basename(name));
      if (!covers || !name.startsWith("covers/") || !fs.existsSync(file)) { res.statusCode = 404; res.end(); return; }
      res.setHeader("Content-Type", "image/jpeg");
      res.setHeader("Cache-Control", "max-age=3600");
      fs.createReadStream(file).pipe(res);
    });
  },
};

export default mergeConfig(base, defineConfig({
  plugins: [mock],
  server: { port: 1431, strictPort: true, fs: { strict: false } },
  ...(buildOut ? { build: { outDir: path.resolve(buildOut), emptyOutDir: false } } : {}),
}));
