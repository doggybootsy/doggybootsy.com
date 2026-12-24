import type { RequestHandler } from "./$types";
import { getPlayer, getWorkshopItem, type PublishedFileDetails, type SteamPlayer } from "$lib/server/steam";
import { PhotonImage, SamplingFilter, resize } from "@cf-wasm/photon";
import { rgbaToThumbHash } from "thumbhash";
import { cacheFactory } from "$lib/utils/cache";
import { type APIEmbedImage } from "discord-api-types/v10";
import { STEAM_API_KEY } from "$env/static/private";
import { createComponentEmbed } from "./component";
import { createStandardEmbed } from "./standard";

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

export const GET: RequestHandler = async ({ params, url }) => {
	if (!STEAM_API_KEY) {
		return Response.json({message: "Internal var STEAM_API_KEY not set!"}, {status: 500, statusText: "Internal Server Error"})
	}

	let item: PublishedFileDetails, creator: SteamPlayer, thumbnail: APIEmbedImage;

	try {
		item = await getWorkshopItem(params.item);
		[creator, thumbnail] = await Promise.all([getPlayer(item.creator), getThumbnail(item.preview_url)]);
	}
	catch (error) {
		console.error(`Failed to retrieve workshop item ${params.item}`, error);
		return Response.json({message: "Failed to retrieve workshop item"}, {status: 404, statusText: "Not Found"});
	}

	const [createEmbed, type] = url.searchParams.get("type") === "component" ? [createComponentEmbed, "component"] : [createStandardEmbed, "standard"];
	const disableMaxLength = url.searchParams.get("disableMaxLength") === "true";

	return Response.json({
		embed: await createEmbed(item, creator, thumbnail, params.item, disableMaxLength),
		lang: "en-US",
		id: params.item,
		type
	});
}
