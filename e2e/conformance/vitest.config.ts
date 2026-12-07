import { defineConfig, mergeConfig } from "vitest/config";
import base from "../vitest.config.js";

// Conformance of a runtime: `pnpm conformance <runtime>` runs e2e/conformance/<runtime>.e2e.ts.
export default mergeConfig(
	base,
	defineConfig({ test: { include: ["e2e/conformance/*.e2e.ts"] } }),
);
