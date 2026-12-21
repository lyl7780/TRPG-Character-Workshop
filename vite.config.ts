import { readFileSync } from "node:fs";
import { defineConfig, normalizePath } from "vite";
import { join } from "node:path";
let directory: string;
export default defineConfig({
  base: "./",
  // Browser profiles can lock their temporary files during release checks.
  // These generated directories never contain dev server inputs.
  server: {
    watch: {
      ignored: ["tmp", "output", "test-results", "playwright-report"].map(
        (name) => normalizePath(join(import.meta.dirname, name)),
      ),
    },
  },
  // Only publish catalogued rules and assets. A file left in public/
  // after removing a preset must not become part of the deployable site.
  plugins: [
    {
      name: "tcw-public-assets",
      apply: "build",
      configResolved(config) {
        directory = config.publicDir;
      },
      generateBundle() {
        const assets = new Set([
          "catalog.json",
          "logo.png",
          "form.ttf",
          "form-wide.ttf",
          "LICENSE.txt",
          "OFL.txt",
          "sea.svg",
          "woods.svg",
          "observatory.svg",
        ]);
        for (const entry of JSON.parse(
          readFileSync(join(directory, "catalog.json"), "utf8"),
        )) {
          assets.add(entry.file);
          if (entry.cover) assets.add(entry.cover);
        }
        for (const fileName of assets) {
          if (!/^[\w-]+(?:\/[\w-]+)*\.[a-z0-9]+$/.test(fileName))
            throw Error("Invalid public file " + fileName);
          this.emitFile({
            type: "asset",
            fileName,
            source: readFileSync(join(directory, fileName)),
          });
        }
      },
    },
  ],
  build: { copyPublicDir: false, license: { fileName: "THIRD-PARTY.md" } },
});
