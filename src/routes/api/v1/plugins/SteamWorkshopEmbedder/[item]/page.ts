import { type PublishedFileDetails, type SteamPlayer } from "$lib/server/steam";
import { type APIEmbed, type APIEmbedImage } from "discord-api-types/v10";
import { truncate } from "./common";
import { getGalleryItems } from "./component";

// https://docs.discord.com/developers/link-previews/component-embeds#adding-the-payload
const MAX_PAYLOAD_BYTES = 3000;
const DESCRIPTION_LENGTHS = [1000, 750, 500, 250, 0];
const MAX_OG_DESCRIPTION_LENGTH = 300;
/** Images narrower than this get cropped too much by the large twitter card */
const MIN_LARGE_CARD_RATIO = 1.5;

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

type MetaTag = [key: string, content: string | number | undefined];

interface PreviewImage {
	url: string;
	width?: number;
	height?: number;
	content_type?: string;
}

/** Open graph tags use "property", everything else uses "name". Tags without any content are left out */
function renderMeta(tags: MetaTag[]): string {
	return tags
		.filter(([, content]) => content !== undefined && content !== "")
		.map(([key, content]) => {
			const attribute = /^(og|article):/.test(key) ? "property" : "name";
			return `<meta ${attribute}="${key}" content="${escapeHtml(String(content))}">`;
		})
		.join("\n\t");
}

/** The og:image:* tags describe the og:image before them, so the order matters */
function imageTags(image: PreviewImage, alt: string): MetaTag[] {
	return [
		["og:image", image.url],
		["og:image:secure_url", image.url.startsWith("https:") ? image.url : undefined],
		["og:image:type", image.content_type],
		["og:image:width", image.width],
		["og:image:height", image.height],
		["og:image:alt", alt]
	];
}

/** A page with link preview tags, people that open it get sent to the workshop item */
export async function createEmbedPage(
	item: PublishedFileDetails,
	creator: SteamPlayer,
	thumbnail: APIEmbedImage | undefined,
	color: number,
	itemId: string,
	pageUrl: string,
	createEmbed: (descriptionLength: number) => Promise<APIEmbed>
): Promise<string> {
	const payload = await createPayload(createEmbed);

	const description = truncate(toPlainText(item.file_description), MAX_OG_DESCRIPTION_LENGTH);
	const steamUrl = `https://steamcommunity.com/sharedfiles/filedetails/?id=${encodeURIComponent(itemId)}`;
	const tags = (item.tags ?? []).map((x) => x.display_name || x.tag);

	// Most sites only use the first image, so the item's own preview goes before the gallery
	const images: PreviewImage[] = (await getGalleryItems(item)).map(({ media }) => ({
		url: media.url,
		width: media.width ?? undefined,
		height: media.height ?? undefined,
		content_type: media.content_type ?? undefined
	}));
	if (item.preview_url) images.unshift(thumbnail ?? { url: item.preview_url });

	const cover = images.at(0);
	const isWide = !!cover?.width && !!cover.height && cover.width / cover.height >= MIN_LARGE_CARD_RATIO;

	const meta = renderMeta([
		["description", description],
		["author", creator.personaname],
		["keywords", tags.join(", ")],
		["theme-color", `#${color.toString(16).padStart(6, "0")}`],

		["og:site_name", "Steam Workshop"],
		["og:type", "article"],
		["og:locale", "en_US"],
		["og:url", pageUrl],
		["og:title", item.title],
		["og:description", description],
		...images.flatMap((image) => imageTags(image, item.title)),

		["article:published_time", new Date(item.time_created * 1000).toISOString()],
		["article:modified_time", new Date(item.time_updated * 1000).toISOString()],
		["article:author", creator.profileurl],
		["article:section", item.app_name],
		...tags.map((tag): MetaTag => ["article:tag", tag]),

		["twitter:card", isWide ? "summary_large_image" : "summary"],
		["twitter:url", pageUrl],
		["twitter:title", item.title],
		["twitter:description", description],
		["twitter:image", cover?.url],
		["twitter:image:alt", cover && item.title],
		// Slack shows these as fields
		["twitter:label1", "Created by"],
		["twitter:data1", creator.personaname],
		["twitter:label2", "Subscribers"],
		["twitter:data2", item.subscriptions.toLocaleString("en-US")]
	]);

	return `<!DOCTYPE html>
<html lang="en" prefix="og: https://ogp.me/ns# article: https://ogp.me/ns/article#">
<head>
	<meta charset="UTF-8">
	<meta name="viewport" content="width=device-width, initial-scale=1.0">
	<title>${escapeHtml(item.title)}</title>
	<meta http-equiv="refresh" content="0; url=${steamUrl}">
	${meta}
	${payload ? `<script id="discord:component-embed" type="application/json">${payload}</script>` : ""}
</head>
<body>
	You should be automatically redirected. If you are not redirected, <a href="${steamUrl}">click here</a>.
</body>
</html>`;
}
