import { MODEL_CATALOG } from "@openfabriq/core";
import { expect, it } from "vitest";
import { piCatalog } from "../../src/agent/pi-catalog.js";

it("core's catalog of models is pi-ai's: after an update of pi-ai, run packages/runner/scripts/model-catalog.ts", () => {
	expect(MODEL_CATALOG).toEqual(piCatalog());
});
