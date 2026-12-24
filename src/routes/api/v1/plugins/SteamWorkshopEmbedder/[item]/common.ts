const HUE_BUCKETS = 24;
/** How colorful an image has to be (0 - 1) before a hue is picked over the plain average */
const MIN_COLORFULNESS = 0.002;

/** Picks the most prominent hue from rgba pixels, images without much color use their average instead */
export function workshopColor(pixels: Uint8Array): number {
	// Each bucket is [red, green, blue, weight]
	const average = [0, 0, 0, 0];
	const hues = Array.from({ length: HUE_BUCKETS }, () => [0, 0, 0, 0]);

	const add = (bucket: number[], r: number, g: number, b: number, weight: number) => {
		bucket[0] += r * weight;
		bucket[1] += g * weight;
		bucket[2] += b * weight;
		bucket[3] += weight;
	};

	for (let i = 0; i < pixels.length; i += 4) {
		const [r, g, b, a] = pixels.subarray(i, i + 4);
		if (a < 128) continue;

		add(average, r, g, b, 1);

		const max = Math.max(r, g, b);
		const chroma = max - Math.min(r, g, b);
		if (!chroma) continue;

		let hue: number;
		if (max === r) hue = ((g - b) / chroma + 6) % 6;
		else if (max === g) hue = (b - r) / chroma + 2;
		else hue = (r - g) / chroma + 4;

		// Cubed so a small vivid area, like a logo, wins over a large dull background
		add(hues[Math.floor((hue / 6) * HUE_BUCKETS) % HUE_BUCKETS], r, g, b, (chroma / 255) ** 3);
	}

	const vivid = hues.reduce((best, bucket) => (bucket[3] > best[3] ? bucket : best));
	const [r, g, b, weight] = vivid[3] > average[3] * MIN_COLORFULNESS ? vivid : average;
	if (!weight) return 0;

	return (Math.round(r / weight) << 16) | (Math.round(g / weight) << 8) | Math.round(b / weight);
}

/** Stable color for items that don't have a usable thumbnail */
export function fallbackColor(creatorId: string, workshopItemId: string): number {
	const input = `${creatorId}:${workshopItemId}`;

	let hash = 0;

	for (let i = 0; i < input.length; i++) {
		hash = Math.imul(hash ^ input.charCodeAt(i), 0x45d9f3b);
	}

	return hash >>> 8 & 0xFFFFFF;
}

export function truncate(text: string, max: number): string {
	if (text.length <= max) return text;

	const cut = text.slice(0, max - 1);
	const end = [cut.lastIndexOf("\n"), cut.lastIndexOf(" ")].find((index) => index > max / 2) ?? cut.length;

	return `${cut.slice(0, end).trimEnd()}…`;
}

// Flags, keycaps, and pictographs with their modifiers and joiners. ©, ® and ™ only count when forced to emoji style
const EMOJI = /(?:\p{Regional_Indicator}{2}|[0-9#*]\uFE0F?\u20E3|[©®™]\uFE0F|(?![©®™])\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\p{Emoji_Modifier})?)*)/u.source;
const LEADING_EMOJI = new RegExp(`^(?:${EMOJI}\\s*)+`, "u");
const TRAILING_EMOJI = new RegExp(`(?:\\s*${EMOJI})+$`, "u");
const ANY_EMOJI = new RegExp(`${EMOJI}\\s*`, "gu");

/**
 * Discord doesn't render masked links that have emoji in their text, so emoji around the text are moved
 * outside the link and any left inside are removed
 * https://github.com/discord/discord-api-docs/issues/6810
 */
export function maskedLink(text: string, url: string): string {
	const leading = text.match(LEADING_EMOJI)?.[0] ?? "";
	const rest = text.slice(leading.length);
	const trailing = rest.match(TRAILING_EMOJI)?.[0] ?? "";
	const label = rest.slice(0, rest.length - trailing.length).replace(ANY_EMOJI, "").trim();

	// Only emoji, so there is no text to mask the url with
	if (!/[^\s*_~|]/.test(label)) return `${text} <${url}>`;

	return `${leading}[${label}](${url})${trailing}`;
}
