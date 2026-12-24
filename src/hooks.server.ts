import type { Handle } from "@sveltejs/kit";

export const handle: Handle = async ({ event, resolve }) => {
	if (!event.url.pathname.startsWith("/api/")) {
		return resolve(event);
	}

	const headers = {
		"Access-Control-Allow-Origin": "*",
		"Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
		"Access-Control-Allow-Headers": "Content-Type, Authorization",
		"Access-Control-Max-Age": "86400"
	};

	if (event.request.method === "OPTIONS") {
		return new Response(null, {
			status: 204,
			headers
		});
	}

	const response = await resolve(event);
	const result = new Response(response.body, response);

	for (const [key, value] of Object.entries(headers)) {
		result.headers.set(key, value);
	}

	return result;
};