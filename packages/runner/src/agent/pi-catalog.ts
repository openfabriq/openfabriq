import {
	getBuiltinModels,
	getBuiltinProviders,
} from "@earendil-works/pi-ai/providers/all";

/**
 * The providers and models Pi knows without asking the network, sorted: a provider with no model of
 * its own here (its list comes from the network) is left out, so validate refuses it.
 */
export function piCatalog(): Record<string, string[]> {
	return Object.fromEntries(
		getBuiltinProviders()
			.map(
				(provider) =>
					[
						provider,
						getBuiltinModels(provider)
							.map((model) => model.id)
							.sort(),
					] as const,
			)
			.filter(([, ids]) => ids.length > 0)
			.sort(([a], [b]) => a.localeCompare(b)),
	);
}
