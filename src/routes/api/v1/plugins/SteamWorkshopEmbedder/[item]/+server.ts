import type { RequestHandler } from "./$types";
import { getPlayer, getWorkshopItem, type PublishedFileDetails, type SteamPlayer } from "$lib/server/steam";
import { PhotonImage, SamplingFilter, resize } from "@cf-wasm/photon";
import { rgbaToThumbHash } from "thumbhash";
import { cacheFactory } from "$lib/utils/cache";
import { type APIEmbedImage } from "discord-api-types/v10";
import { STEAM_API_KEY } from "$env/static/private";
import { fallbackColor, workshopColor } from "./common";
import { createComponentEmbed } from "./component";
import { createEmbedPage } from "./page";
import { createStandardEmbed } from "./standard";

const cache = cacheFactory();

function toBase64(buffer: Uint8Array, alphabet: "base64" | "base64url" = "base64") {
	if (typeof buffer.toBase64 === "function") return buffer.toBase64({alphabet});
	return Buffer.from(buffer).toString(alphabet);
}

interface Thumbnail {
	image: APIEmbedImage;
	color: number;
}

async function getThumbnail(url: string): Promise<Thumbnail> {
	return cache<Promise<Thumbnail>>(url, async () => {
		const request = await fetch(url);
		const buffer = new Uint8Array(await request.arrayBuffer());

		const contentType = request.headers
			.get("content-type")
			?.split(";")[0];

		const image = PhotonImage.new_from_byteslice(buffer);

		const out = resize(image, 100, 100, SamplingFilter.Nearest);

		const pixels = out.get_raw_pixels();

		const thumbhash = rgbaToThumbHash(
			out.get_width(),
			out.get_height(),
			pixels
		);

		return {
			image: {
				content_type: contentType,
				height: image.get_height(),
				width: image.get_width(),
				placeholder: toBase64(thumbhash),
				url,
				proxy_url: url
			},
			color: workshopColor(pixels)
		};
	});
}

/** Thumbnails are optional on workshop items, and a broken one shouldn't stop the rest from being embedded */
async function tryGetThumbnail(url: string): Promise<Thumbnail | undefined> {
	if (!url) return;

	try {
		return await getThumbnail(url);
	}
	catch (error) {
		console.error(`Failed to load thumbnail ${url}`, error);
	}
}

export const GET: RequestHandler = async ({ params, url }) => {
	if (!STEAM_API_KEY) {
		return Response.json({message: "Internal var STEAM_API_KEY not set!"}, {status: 500, statusText: "Internal Server Error"})
	}

	let item: PublishedFileDetails, creator: SteamPlayer, thumbnail: Thumbnail | undefined;

	try {
		item = await getWorkshopItem(params.item);
		[creator, thumbnail] = await Promise.all([getPlayer(item.creator), tryGetThumbnail(item.preview_url)]);
	}
	catch (error) {
		console.error(`Failed to retrieve workshop item ${params.item}`, error);
		return Response.json({message: "Failed to retrieve workshop item"}, {status: 404, statusText: "Not Found"});
	}

	const color = thumbnail?.color ?? fallbackColor(item.creator, params.item);

	if (url.searchParams.has("embed")) {
		const html = await createEmbedPage(item, creator, thumbnail?.image, color, params.item, url.href, (descriptionLength) =>
			createComponentEmbed(item, creator, thumbnail?.image, color, params.item, false, descriptionLength)
		);

		return new Response(html, { headers: { "Content-Type": "text/html; charset=utf-8" } });
	}

	const [createEmbed, type] = url.searchParams.get("type") === "component" ? [createComponentEmbed, "component"] : [createStandardEmbed, "standard"];
	const disableMaxLength = url.searchParams.get("disableMaxLength") === "true";

	return Response.json({
		embed: await createEmbed(item, creator, thumbnail?.image, color, params.item, disableMaxLength),
		lang: "en-US",
		id: params.item,
		type
	});
}
