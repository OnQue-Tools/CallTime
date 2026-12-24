import { defineConfig } from "vitest/config";

// Vitest runs only the React render tests (.tsx). Everything else runs under node --test (see the
// "test" script in package.json), so the two runners never pick up each other's files.
export default defineConfig({
  esbuild: { jsx: "automatic" },
  test: {
    include: ["test/**/*.test.tsx"],
    environment: "node",
  },
});
