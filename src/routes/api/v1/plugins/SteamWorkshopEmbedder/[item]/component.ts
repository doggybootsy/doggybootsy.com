import { type PublishedFileDetails, type SteamPlayer } from "$lib/server/steam";
import {
	ButtonStyle,
	ComponentType,
	EmbedType,
	SeparatorSpacingSize,
	type APIComponentEmbedButton,
	type APIComponentInEmbedContainer,
	type APIEmbed,
	type APIEmbedImage,
	type APIMediaGalleryItem,
	type APITextDisplayComponent
} from "discord-api-types/v10";
import { cacheFactory } from "$lib/utils/cache";
import { maskedLink, truncate } from "./common";

function formatWorkshopText(text: string): string {
	return text
		.replace(/\r\n?/g, "\n")
		.replace(/\[b\]([\s\S]*?)\[\/b\]/gi, "**$1**")
		.replace(/\[i\]([\s\S]*?)\[\/i\]/gi, "*$1*")
		.replace(/\[u\]([\s\S]*?)\[\/u\]/gi, "__$1__")
		.replace(/\[strike\]([\s\S]*?)\[\/strike\]/gi, "~~$1~~")
		.replace(/\[spoiler\]([\s\S]*?)\[\/spoiler\]/gi, "||$1||")

		.replace(/\[url\]([\s\S]*?)\[\/url\]/gi, "<$1>")

		.replace(/\[img\][\s\S]*?\[\/img\]/gi, "")
		.replace(/\[previewyoutube=.*?\][\s\S]*?\[\/previewyoutube\]/gi, "")
		.replace(/\[h1\]([\s\S]*?)\[\/h1\]/gi, "## $1")
		.replace(/\[h2\]([\s\S]*?)\[\/h2\]/gi, "### $1")
		.replace(/\[h3\]([\s\S]*?)\[\/h3\]/gi, "#### $1")

		.replace(/\[quote\]([\s\S]*?)\[\/quote\]/gi, (_, text) =>
			text
				.trim()
				.split("\n")
				.map((line: string) => `> ${line}`)
				.join("\n")
		)

		.replace(/\[list\]/gi, "")
		.replace(/\[\/list\]/gi, "")
		.replace(/\[\*\]/g, "• ")

		.replace(/\[color=[^\]]+\]([\s\S]*?)\[\/color\]/gi, "$1")
		.replace(/\[size=[^\]]+\]([\s\S]*?)\[\/size\]/gi, "$1")

		.replace(/\[(?:table|tr|td|th).*?\]/gi, "")
		.replace(/\[\/(?:table|tr|td|th)\]/gi, "")

		// Links are built in the same pass that strips unknown tags, so their brackets are never rescanned
		.replace(/\[url=([^\]]+)\]([\s\S]*?)\[\/url\]|\[[^\]]+\]/gi, (_, href?: string, label?: string) => {
			const text = label?.replace(/\[[^\]]+\]/g, "").trim();

			// Links around an image have no text left (or only leftover markdown), so drop them
			return text && /[^\s*_~|]/.test(text) ? maskedLink(text, href!) : "";
		})

		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

const MAX_DESCRIPTION_LENGTH = 1000;
const MAX_GALLERY_ITEMS = 4;
const GALLERY_WIDTH = 1280;
const GALLERY_HEIGHT = 720;

const compactNumber = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

function escapeMarkdown(text: string): string {
	return text.replace(/[\\*_~`|[\]<>#]/g, "\\$&");
}

function workshopDescriptionToText(description: string, nextId: () => number, maxLength: number): APIComponentInEmbedContainer[] {
	const components: APIComponentInEmbedContainer[] = [];
	let remaining = maxLength;

	for (const section of description.split(/\[hr\]/gi)) {
		if (remaining <= 0) break;

		const text = formatWorkshopText(section);
		if (!text) continue;

		if (components.length) {
			components.push({ type: ComponentType.Separator, id: nextId(), divider: true, spacing: SeparatorSpacingSize.Large });
		}

		components.push({ type: ComponentType.TextDisplay, id: nextId(), content: truncate(text, remaining) });

		remaining -= text.length;
	}

	return components;
}

const cache = cacheFactory();

/** Reads the size out of the gif's header, so the whole file doesn't need to be downloaded */
async function getGifSize(url: string): Promise<{ width: number; height: number }> {
	return cache<Promise<{ width: number; height: number }>>(url, async () => {
		const response = await fetch(url, { headers: { Range: "bytes=0-9" } });
		const buffer = await response.arrayBuffer();

		if (!new TextDecoder().decode(buffer.slice(0, 6)).startsWith("GIF8")) throw new Error(`Not a gif: ${url}`);

		const view = new DataView(buffer);
		return { width: view.getUint16(6, true), height: view.getUint16(8, true) };
	});
}

export async function getGalleryItems(item: PublishedFileDetails): Promise<APIMediaGalleryItem[]> {
	const previews = (item.previews ?? [])
		.filter((preview) => preview.preview_type === 0 && preview.url)
		.sort((a, b) => a.sortorder - b.sortorder)
		.slice(0, MAX_GALLERY_ITEMS);

	return Promise.all(
		previews.map(async (preview) => {
			const url = new URL(preview.url!);
			url.search = new URLSearchParams({
				imw: GALLERY_WIDTH.toString(),
				imh: GALLERY_HEIGHT.toString(),
				ima: "fit",
				impolicy: "Letterbox",
				imcolor: "#000000",
				letterbox: "true"
			}).toString();

			// Steam doesn't letterbox gifs, so they keep their own aspect ratio
			const isGif = preview.filename?.toLowerCase().endsWith(".gif");
			const size = { width: GALLERY_WIDTH, height: GALLERY_HEIGHT };
			const { width, height } = isGif ? await getGifSize(url.href).catch(() => size) : size;

			return {
				media: {
					url: url.href,
					proxy_url: url.href,
					width,
					height,
					content_type: isGif ? "image/gif" : "image/jpeg"
				},
				description: item.title,
				spoiler: false
			};
		})
	);
}

function linkButton(id: number, label: string, emoji: string, url: string): APIComponentEmbedButton {
	return { type: ComponentType.Button, id, style: ButtonStyle.Link, label, emoji: { name: emoji }, url };
}

export async function createComponentEmbed(
	item: PublishedFileDetails,
	creator: SteamPlayer,
	thumbnail: APIEmbedImage | undefined,
	color: number,
	itemId: string,
	disableMaxLength = false,
	maxDescriptionLength = MAX_DESCRIPTION_LENGTH
): Promise<APIEmbed> {
	// The embed never goes through Discord's API, so nothing else assigns the component ids
	let id = 1;

	const containerId = id++;
	const url = `https://steamcommunity.com/sharedfiles/filedetails/?id=${itemId}`;
	const appId = item.consumer_appid ?? item.consumer_app_id;

	const byline = [`by ${maskedLink(escapeMarkdown(creator.personaname), creator.profileurl)}`];
	if (item.app_name) byline.push(`for **${escapeMarkdown(item.app_name)}**`);

	const stats = [
		`${compactNumber.format(item.subscriptions)} subscribers`,
		`${compactNumber.format(item.favorited)} favorites`
	];

	const votes = item.vote_data ? item.vote_data.votes_up + item.vote_data.votes_down : 0;
	if (item.vote_data && votes > 0) {
		stats.push(`${Math.round((item.vote_data.votes_up / votes) * 100)}% positive`);
	}

	const header: APITextDisplayComponent[] = [
		{
			type: ComponentType.TextDisplay,
			id: id++,
			content: `## ${maskedLink(escapeMarkdown(item.title), url)}\n${byline.join(" ")}`
		},
		{ type: ComponentType.TextDisplay, id: id++, content: `-# ${stats.join(" • ")}` }
	];

	const components: APIComponentInEmbedContainer[] = [];

	// Sections require an accessory, so without a thumbnail the text goes straight into the container
	if (thumbnail) {
		components.push({
			type: ComponentType.Section,
			id: id++,
			components: header,
			accessory: {
				type: ComponentType.Thumbnail,
				id: id++,
				media: {
					url: thumbnail.url,
					proxy_url: thumbnail.proxy_url,
					width: thumbnail.width,
					height: thumbnail.height,
					content_type: thumbnail.content_type,
					placeholder: thumbnail.placeholder,
					placeholder_version: 1
				},
				description: item.title,
				spoiler: false
			}
		});
	}
	else components.push(...header);

	const description = workshopDescriptionToText(
		item.file_description,
		() => id++,
		disableMaxLength ? Infinity : maxDescriptionLength
	);
	if (description.length) {
		components.push(
			{ type: ComponentType.Separator, id: id++, divider: true, spacing: SeparatorSpacingSize.Large },
			...description
		);
	}

	const items = await getGalleryItems(item);
	if (items.length) components.push({ type: ComponentType.MediaGallery, id: id++, items });

	const footer = [`-# Updated <t:${item.time_updated}:R> • Posted <t:${item.time_created}:D>`];
	if (item.tags?.length) {
		footer.unshift(`-# 🏷️ ${item.tags.map((x) => escapeMarkdown(x.display_name || x.tag)).join(" • ")}`);
	}

	components.push(
		{ type: ComponentType.Separator, id: id++, divider: true, spacing: SeparatorSpacingSize.Large },
		{ type: ComponentType.TextDisplay, id: id++, content: footer.join("\n") },
		{
			type: ComponentType.ActionRow,
			id: id++,
			components: [
				linkButton(id++, "View on Steam", "🔗", url),
				linkButton(id++, "Changelog", "📝", `https://steamcommunity.com/sharedfiles/filedetails/changelog/${itemId}`),
				linkButton(id++, "More by creator", "🧰", `https://steamcommunity.com/profiles/${item.creator}/myworkshopfiles/${appId ? `?appid=${appId}` : ""}`)
			]
		}
	);

	return {
		type: EmbedType.Components,
		url,
		color,
		components: [
			{ type: ComponentType.Container, id: containerId, accent_color: color, spoiler: false, components }
		]
	};
}
