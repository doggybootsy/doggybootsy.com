import { type PublishedFileDetails } from "$lib/server/steam";
import { type APIEmbed } from "discord-api-types/v10";
import { truncate } from "./common";

// https://docs.discord.com/developers/link-previews/component-embeds#adding-the-payload
const MAX_PAYLOAD_BYTES = 3000;
const DESCRIPTION_LENGTHS = [1000, 750, 500, 250, 0];
const MAX_OG_DESCRIPTION_LENGTH = 300;

const HTML_ENTITIES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" };

function escapeHtml(text: string): string {
	return text.replace(/[&<>"']/g, (char) => HTML_ENTITIES[char]);
}

function toPlainText(description: string): string {
	return description
		.replace(/\[(img|previewyoutube)\b[^\]]*\][\s\S]*?\[\/\1\]/gi, "")
		.replace(/\[[^\]]*\]/g, "")
		.replace(/\s+/g, " ")
		.trim();
}

function toPayload(embed: APIEmbed): string {
	return JSON.stringify({ component: embed.components![0] }, (key, value) => {
		// Discord fills in the rest of the media itself, and leaving out the defaults saves bytes
		if (key === "media") return { url: value.url };
		if (key === "id" || value === false) return undefined;
		return value;
	}).replace(/</g, "\\u003c"); // Stops a "</script>" in the text from closing the tag
}

/** Uses the longest description that still fits in Discord's limit, or nothing so the open graph tags get used */
async function createPayload(createEmbed: (descriptionLength: number) => Promise<APIEmbed>): Promise<string | undefined> {
	for (const length of DESCRIPTION_LENGTHS) {
		const payload = toPayload(await createEmbed(length));
		if (new TextEncoder().encode(payload).length <= MAX_PAYLOAD_BYTES) return payload;
	}
}

/** A page with link preview tags, people that open it get sent to the workshop item */
export async function createEmbedPage(
	item: PublishedFileDetails,
	color: number,
	itemId: string,
	pageUrl: string,
	createEmbed: (descriptionLength: number) => Promise<APIEmbed>
): Promise<string> {
	const payload = await createPayload(createEmbed);

	const title = escapeHtml(item.title);
	const description = escapeHtml(truncate(toPlainText(item.file_description), MAX_OG_DESCRIPTION_LENGTH));
	const image = item.preview_url && escapeHtml(item.preview_url);
	const steamUrl = `https://steamcommunity.com/sharedfiles/filedetails/?id=${encodeURIComponent(itemId)}`;

	return `<!DOCTYPE html>
<html lang="en">
<head>
	<meta charset="UTF-8">
	<meta name="viewport" content="width=device-width, initial-scale=1.0">
	<title>${title}</title>
	<meta http-equiv="refresh" content="0; url=${steamUrl}">
	<meta name="theme-color" content="#${color.toString(16).padStart(6, "0")}">

	<meta property="og:site_name" content="Steam Workshop">
	<meta property="og:type" content="website">
	<meta property="og:url" content="${escapeHtml(pageUrl)}">
	<meta property="og:title" content="${title}">
	<meta property="og:description" content="${description}">
	${image ? `<meta property="og:image" content="${image}">` : ""}

	<meta name="twitter:card" content="summary">
	<meta name="twitter:title" content="${title}">
	<meta name="twitter:description" content="${description}">
	${image ? `<meta name="twitter:image" content="${image}">` : ""}

	${payload ? `<script id="discord:component-embed" type="application/json">${payload}</script>` : ""}
</head>
<body>
	You should be automatically redirected. If you are not redirected, <a href="${steamUrl}">click here</a>.
</body>
</html>`;
}
