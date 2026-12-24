export function cacheFactory({
	/** @default 30 minutes */
	expires = 30 * 60 * 1000
}: {expires?: number} = {}): <T>(id: string, factory: () => T) => T {
	const cache = Object.create(null);

	return (id, factory) => {
		if (id in cache) return cache[id];

		const value = cache[id] = factory();
		const remove = () => {
			if (cache[id] === value) delete cache[id];
		};

		setTimeout(remove, expires);

		// Don't hold onto failures, otherwise one bad request keeps failing until it expires
		if (value instanceof Promise) value.catch(remove);

		return value;
	}
}
