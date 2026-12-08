import { expect, it } from "vitest";
import { isSafeUrl } from "../src/urls.js";

it("lets a key travel over https, or over http to this machine only", () => {
	for (const url of [
		"https://llm.example.com",
		"http://localhost:4000",
		"http://127.0.0.1:4000/v1",
		"http://[::1]:4000/v1",
	])
		expect(isSafeUrl(url), url).toBe(true);
	for (const url of ["http://10.0.0.5:8000/v1", "http://[::2]:4000", "nope"])
		expect(isSafeUrl(url), url).toBe(false);
});
