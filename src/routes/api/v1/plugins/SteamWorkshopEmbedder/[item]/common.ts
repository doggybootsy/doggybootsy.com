export function workshopColor(creatorId: string, workshopItemId: string): number {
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
