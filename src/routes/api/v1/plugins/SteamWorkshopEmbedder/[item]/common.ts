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
