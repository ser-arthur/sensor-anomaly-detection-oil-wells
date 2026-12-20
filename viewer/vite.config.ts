import { defineConfig } from "vitest/config";

export default defineConfig({
  base: "./",
  build: { target: "es2022" },
  test: {
    environment: "node",
    // Some tests read style.css as text, so the test runner keeps the file's contents.
    css: { include: [/style\.css/] },
  },
});
