import { defineConfig } from "tsup";

export default defineConfig({
  clean: true,
  entry: ["src/cli.ts", "src/index.ts"],
  format: ["esm"],
  minify: false,
  outDir: "dist",
  platform: "node",
  shims: false,
  sourcemap: true,
  splitting: false,
  target: "node20"
});
