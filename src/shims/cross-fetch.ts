/**
 * Cross-fetch shim for Obsidian
 *
 * This module provides a fetch implementation that uses Obsidian's requestUrl
 * to bypass CORS restrictions. It's used as an alias for 'cross-fetch' in esbuild.
 */

import { requestUrl } from "obsidian";

// Status codes that must not have a body per HTTP spec
const NULL_BODY_STATUS = [101, 103, 204, 205, 304];

/**
 * Fetch implementation using Obsidian's requestUrl API
 */
async function obsidianFetch(
	input: RequestInfo | URL,
	init?: RequestInit
): Promise<Response> {
	const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
	const method = init?.method || "GET";
	const headers = init?.headers as Record<string, string> | undefined;
	const body = init?.body as string | undefined;

	try {
		const response = await requestUrl({
			url,
			method,
			headers: headers || {},
			body,
			throw: false,
		});

		// Create Response-compatible headers
		const responseHeaders = new Headers();
		if (response.headers) {
			for (const [key, value] of Object.entries(response.headers)) {
				responseHeaders.set(key, value);
			}
		}

		// Status codes like 204 (No Content) must not have a body
		const responseBody = NULL_BODY_STATUS.includes(response.status) ? null : response.text;

		// Create a Response-like object
		return new Response(responseBody, {
			status: response.status,
			statusText: response.status >= 200 && response.status < 300 ? "OK" : "Error",
			headers: responseHeaders,
		});
	} catch (error) {
		console.error("[cross-fetch shim] Fetch error:", error);
		throw error;
	}
}

// Export as both named and default exports to match cross-fetch API
export { obsidianFetch as fetch };
export default obsidianFetch;
