import { type PublishedFileDetails, type SteamPlayer } from "$lib/server/steam";
import {
	EmbedType,
	type APIEmbed,
	type APIEmbedField,
	type APIEmbedImage
} from "discord-api-types/v10";
import { maskedLink, truncate, workshopColor } from "./common";

// https://docs.discord.com/developers/resources/message#embed-object-embed-limits
const MAX_EMBED_LENGTH = 6000;
const MAX_TITLE_LENGTH = 256;
const MAX_AUTHOR_LENGTH = 256;
const MAX_DESCRIPTION_LENGTH = 4096;
const MAX_FIELD_VALUE_LENGTH = 1024;

function workshopDescriptionToText(description: string): string {
	return description
		.replace(/\r\n?/g, "\n")
		.replace(/\[b\]([\s\S]*?)\[\/b\]/gi, "**$1**")
		.replace(/\[i\]([\s\S]*?)\[\/i\]/gi, "*$1*")
		.replace(/\[u\]([\s\S]*?)\[\/u\]/gi, "__$1__")
		.replace(/\[strike\]([\s\S]*?)\[\/strike\]/gi, "~~$1~~")
		.replace(/\[spoiler\]([\s\S]*?)\[\/spoiler\]/gi, "||$1||")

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

		// Links are built in the same pass that strips unknown tags, so their brackets are never rescanned
		.replace(/\[url=([^\]]+)\]([\s\S]*?)\[\/url\]|\[[^\]]+\]/gi, (_, href?: string, label?: string) => {
			const text = label?.replace(/\[[^\]]+\]/g, "").trim();

			// Links around an image have no text left (or only leftover markdown), so drop them
			return text && /[^\s*_~|]/.test(text) ? maskedLink(text, href!) : "";
		})

		.replace(/\n{3,}/g, "\n\n")
		.trim();
}

export function createStandardEmbed(
	item: PublishedFileDetails,
	creator: SteamPlayer,
	thumbnail: APIEmbedImage,
	itemId: string,
	disableMaxLength = false
): APIEmbed {
	const limit = (text: string, max: number) => disableMaxLength ? text : truncate(text, max);

	const description = workshopDescriptionToText(item.file_description);
	const title = limit(item.title, MAX_TITLE_LENGTH);
	const authorName = limit(creator.personaname, MAX_AUTHOR_LENGTH);
	const footerText = "Last Updated";

	const fields: APIEmbedField[] = [
		{ name: "Subscriptions", value: item.subscriptions.toString(), inline: true },
		{ name: "Favorites", value: item.favorited.toString(), inline: true },
		{ name: "Followers", value: item.followers.toString(), inline: true }
	];

	// Discord rejects fields with an empty value
	const tags = item.tags?.map((x) => x.display_name || x.tag).join(", ");
	if (tags) fields.push({ name: "Tags", value: limit(tags, MAX_FIELD_VALUE_LENGTH), inline: false });

	// All of the embed's text shares one limit, so the description only gets what the rest leaves over
	const used = [title, authorName, footerText, ...fields.flatMap((field) => [field.name, field.value])]
		.reduce((total, text) => total + text.length, 0);
	const descriptionLength = Math.min(MAX_DESCRIPTION_LENGTH, MAX_EMBED_LENGTH - used);

	return {
		title,
		author: {
			name: authorName,
			url: creator.profileurl,
			icon_url: creator.avatarmedium,
			proxy_icon_url: creator.avatarmedium
		},
		color: workshopColor(item.creator, itemId),
		description: limit(description, descriptionLength),
		fields,
		thumbnail,
		footer: {
			text: footerText
		},
		timestamp: new Date(item.time_updated * 1000).toISOString(),
		type: EmbedType.Rich,
		url: `https://steamcommunity.com/sharedfiles/filedetails/?id=${itemId}`
	};
}
