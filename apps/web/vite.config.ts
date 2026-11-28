import { fileURLToPath, URL } from "node:url";
import qrcode from "qrcode-generator";
import { mediaPlugin } from "./media-plugin.ts";
import { defineConfig, type Plugin } from "vite";

/** The installed glasses build the QR code opens (Even app -> Even Hub -> Scan QR). */
const G2_APP_URL = "https://omotenashi.qolso.com/app/";
const QR_PATH = "media/g2-qr.svg";

function g2QrPlugin(): Plugin {
  const svg = (): string => {
    const code = qrcode(0, "M");
    code.addData(G2_APP_URL);
    code.make();
    return code.createSvgTag({ cellSize: 6, margin: 24, scalable: true });
  };
  return {
    name: "omotenashi-g2-qr",
    configureServer(server) {
      server.middlewares.use(`/${QR_PATH}`, (_req, res) => {
        res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
        res.end(svg());
      });
    },
    generateBundle() {
      this.emitFile({ type: "asset", fileName: QR_PATH, source: svg() });
    },
  };
}

export default defineConfig({
  base: "./",
  publicDir: fileURLToPath(new URL("../site", import.meta.url)),
  plugins: [g2QrPlugin(), mediaPlugin()],
  build: { target: "es2022", assetsInlineLimit: 0, sourcemap: false },
  server: { host: "127.0.0.1", port: 0, strictPort: true },
});
