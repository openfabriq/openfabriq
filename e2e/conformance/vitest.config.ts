import { defineConfig } from "vitest/config";
import base from "../vitest.config.js";

// Conformance of a runtime: `pnpm conformance <runtime>` runs e2e/conformance/<runtime>.e2e.ts.
export default defineConfig({
	...base,
	test: { ...base.test, include: ["e2e/conformance/*.e2e.ts"] },
});
