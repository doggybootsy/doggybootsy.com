import type { RequestHandler } from "./$types";
import { getPlayer, getWorkshopItem, type PublishedFileDetails, type SteamPlayer } from "$lib/server/steam";
import { PhotonImage, SamplingFilter, resize } from "@cf-wasm/photon";
import { rgbaToThumbHash } from "thumbhash";
import { cacheFactory } from "$lib/utils/cache";
import {
	ButtonStyle,
	ComponentType,
	EmbedType,
	SeparatorSpacingSize,
	type APIComponentEmbedButton,
	type APIComponentInEmbedContainer,
	type APIEmbed,
	type APIEmbedImage,
	type APIMediaGalleryItem
} from "discord-api-types/v10";
import { STEAM_API_KEY } from "$env/static/private";

function workshopColor(creatorId: string, workshopItemId: string): number {
	const input = `${creatorId}:${workshopItemId}`;

	let hash = 0;

	for (let i = 0; i < input.length; i++) {
		hash = Math.imul(hash ^ input.charCodeAt(i), 0x45d9f3b);
	}

	return hash >>> 8 & 0xFFFFFF;
}

function workshopDescriptionToText(description: string): string {
	return description
		.replace(/\r\n?/g, "\n")
		.replace(/\[b\]([\s\S]*?)\[\/b\]/gi, "**$1**")
		.replace(/\[i\]([\s\S]*?)\[\/i\]/gi, "*$1*")
		.replace(/\[u\]([\s\S]*?)\[\/u\]/gi, "__$1__")
		.replace(/\[strike\]([\s\S]*?)\[\/strike\]/gi, "~~$1~~")
		.replace(/\[spoiler\]([\s\S]*?)\[\/spoiler\]/gi, "||$1||")

		.replace(/\[url=([^\]]+)\]([\s\S]*?)\[\/url\]/gi, "[no kil|$2]($1)")
		.replace(/\[url\]([\s\S]*?)\[\/url\]/gi, "<$1>")

		.replace(/\[img\][\s\S]*?\[\/img\]/gi, "")
		.replace(/\[previewyoutube=.*?\][\s\S]*?\[\/previewyoutube\]/gi, "")
		.replace(/\[h1\]([\s\S]*?)\[\/h1\]/gi, "# $1")
		.replace(/\[h2\]([\s\S]*?)\[\/h2\]/gi, "## $1")
		.replace(/\[h3\]([\s\S]*?)\[\/h3\]/gi, "### $1")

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

		.replace(/\[hr\]/gi, "──────────")

		.replace(/\[color=[^\]]+\]([\s\S]*?)\[\/color\]/gi, "$1")
		.replace(/\[size=[^\]]+\]([\s\S]*?)\[\/size\]/gi, "$1")

		.replace(/\[(?:table|tr|td|th).*?\]/gi, "")
		.replace(/\[\/(?:table|tr|td|th)\]/gi, "")

		.replace(/\[([^\]]+)\]/g, (_, match) => {			
			if (match.startsWith("no kil|")) return `[${match.slice(7)}]`;
			return "";
		})

		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

const cache = cacheFactory();

function toBase64(buffer: Uint8Array, alphabet: "base64" | "base64url" = "base64") {
	if (typeof buffer.toBase64 === "function") return buffer.toBase64({alphabet});
	return Buffer.from(buffer).toString(alphabet);
}

async function getThumbnail(url: string): Promise<APIEmbedImage> {
	return cache<Promise<APIEmbedImage>>(url, async () => {
		const request = await fetch(url);
		const buffer = new Uint8Array(await request.arrayBuffer());

		const contentType = request.headers
			.get("content-type")
			?.split(";")[0];

		const image = PhotonImage.new_from_byteslice(buffer);

		const out = resize(image, 100, 100, SamplingFilter.Nearest);

		const thumbhash = rgbaToThumbHash(
			out.get_width(),
			out.get_height(),
			out.get_raw_pixels()
		);

		return {
			content_type: contentType,
			height: image.get_height(),
			width: image.get_width(),
			placeholder: toBase64(thumbhash),
			url,
			proxy_url: url
		}
	});
}

const MAX_DESCRIPTION_LENGTH = 1000;
const MAX_GALLERY_ITEMS = 4;
const GALLERY_WIDTH = 1280;
const GALLERY_HEIGHT = 720;

const compactNumber = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });

function escapeMarkdown(text: string): string {
	return text.replace(/[\\*_~`|[\]<>#]/g, "\\$&");
}

/** Cuts at the last line (or word) that fits, so words and links are less likely to be split */
function truncate(text: string, max: number): string {
	if (text.length <= max) return text;

	const cut = text.slice(0, max);
	const end = [cut.lastIndexOf("\n"), cut.lastIndexOf(" ")].find((index) => index > max / 2) ?? max;

	return `${cut.slice(0, end).trimEnd()}…`;
}

function getGalleryItems(item: PublishedFileDetails): APIMediaGalleryItem[] {
	return (item.previews ?? [])
		.filter((preview) => preview.preview_type === 0 && preview.url)
		.sort((a, b) => a.sortorder - b.sortorder)
		.slice(0, MAX_GALLERY_ITEMS)
		.map((preview) => {
			// Discord's client needs the dimensions, so have Steam letterbox to a known size instead of decoding every image
			const url = new URL(preview.url!);
			url.search = new URLSearchParams({
				imw: GALLERY_WIDTH.toString(),
				imh: GALLERY_HEIGHT.toString(),
				ima: "fit",
				impolicy: "Letterbox",
				imcolor: "#000000",
				letterbox: "true"
			}).toString();

			return {
				media: {
					url: url.href,
					proxy_url: url.href,
					width: GALLERY_WIDTH,
					height: GALLERY_HEIGHT,
					content_type: preview.filename?.toLowerCase().endsWith(".gif") ? "image/gif" : "image/jpeg"
				},
				description: item.title,
				spoiler: false
			};
		});
}

function linkButton(id: number, label: string, emoji: string, url: string): APIComponentEmbedButton {
	return { type: ComponentType.Button, id, style: ButtonStyle.Link, label, emoji: { name: emoji }, url };
}

function createComponentEmbed(
	item: PublishedFileDetails,
	creator: SteamPlayer,
	thumbnail: APIEmbedImage,
	itemId: string
): APIEmbed {
	// The embed never goes through Discord's API, so nothing else assigns the component ids
	let id = 1;

	const containerId = id++;
	const url = `https://steamcommunity.com/sharedfiles/filedetails/?id=${itemId}`;
	const appId = item.consumer_appid ?? item.consumer_app_id;
	const color = workshopColor(item.creator, itemId);

	const byline = [`by [${escapeMarkdown(creator.personaname)}](${creator.profileurl})`];
	if (item.app_name) byline.push(`for **${escapeMarkdown(item.app_name)}**`);

	const stats = [
		`📥 **${compactNumber.format(item.subscriptions)}** subscribers`,
		`⭐ **${compactNumber.format(item.favorited)}** favorites`,
		`👀 **${compactNumber.format(item.views)}** views`
	];

	const votes = item.vote_data ? item.vote_data.votes_up + item.vote_data.votes_down : 0;
	if (item.vote_data && votes > 0) {
		const percent = Math.round((item.vote_data.votes_up / votes) * 100);
		stats.push(`👍 **${percent}%** of ${compactNumber.format(votes)} ratings`);
	}
	if (item.num_comments_public) {
		stats.push(`💬 **${compactNumber.format(item.num_comments_public)}** comments`);
	}

	const components: APIComponentInEmbedContainer[] = [
		{
			type: ComponentType.Section,
			id: id++,
			components: [
				{
					type: ComponentType.TextDisplay,
					id: id++,
					content: `## [${escapeMarkdown(item.title)}](${url})\n${byline.join(" ")}`
				},
				{ type: ComponentType.TextDisplay, id: id++, content: stats.join("\n") }
			],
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
		}
	];

	const description = truncate(workshopDescriptionToText(item.file_description), MAX_DESCRIPTION_LENGTH);
	if (description) {
		components.push(
			{ type: ComponentType.Separator, id: id++, divider: true, spacing: SeparatorSpacingSize.Small },
			{ type: ComponentType.TextDisplay, id: id++, content: description }
		);
	}

	const items = getGalleryItems(item);
	if (items.length) components.push({ type: ComponentType.MediaGallery, id: id++, items });

	const footer = [`-# Updated <t:${item.time_updated}:R> • Posted <t:${item.time_created}:D>`];
	if (item.tags?.length) {
		footer.unshift(`-# 🏷️ ${item.tags.map((x) => escapeMarkdown(x.display_name || x.tag)).join(" • ")}`);
	}

	components.push(
		{ type: ComponentType.Separator, id: id++, divider: true, spacing: SeparatorSpacingSize.Small },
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

function createStandardEmbed(
	item: PublishedFileDetails,
	creator: SteamPlayer,
	thumbnail: APIEmbedImage,
	itemId: string
): APIEmbed {
	return {
		title: item.title,
		author: {
			name: creator.personaname,
			url: creator.profileurl,
			icon_url: creator.avatarmedium,
			proxy_icon_url: creator.avatarmedium
		},
		color: workshopColor(item.creator, itemId),
		description: workshopDescriptionToText(item.file_description).slice(0, 4096).trim(),
		fields: [
			{
				name: "Subscriptions",
				value: item.subscriptions.toString(),
				inline: true
			},
			{
				name: "Favorites",
				value: item.favorited.toString(),
				inline: true
			},
			{
				name: "Followers",
				value: item.followers.toString(),
				inline: true
			},
			{
				name: "Tags",
				value: item.tags.map(x => x.display_name || x.tag).join(", "),
				inline: false
			}
		],
		thumbnail,
		footer: {
			text: "Last Updated"
		},
		timestamp: new Date(item.time_updated * 1000).toISOString(),
		type: EmbedType.Rich,
		url: `https://steamcommunity.com/sharedfiles/filedetails/?id=${itemId}`
	};
}

export const GET: RequestHandler = async ({ params, request }) => {
	if (!STEAM_API_KEY) {
		return Response.json({message: "Internal var STEAM_API_KEY not set!"}, {status: 500, statusText: "Internal Server Error"})
	}

	let item: PublishedFileDetails, creator: SteamPlayer, thumbnail: APIEmbedImage;

	try {
		item = await getWorkshopItem(params.item);
		[creator, thumbnail] = await Promise.all([getPlayer(item.creator), getThumbnail(item.preview_url)]);
	}
	catch {
		return Response.json({message: "Failed to retrieve workshop item"}, {status: 404, statusText: "Not Found"});
	}

	const [createEmbed, type] = new URL(request.url).searchParams.get("type") === "component" ? [createComponentEmbed, "component"] : [createStandardEmbed, "standard"];

	return Response.json({
		embed: createEmbed(item, creator, thumbnail, params.item),
		lang: "en-US",
		id: params.item,
		type
	});
}
