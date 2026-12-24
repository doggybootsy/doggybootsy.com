import { STEAM_API_KEY } from "$env/static/private";
import type { PublishedFileDetails } from "$lib/server/steam/types";
import { cacheFactory } from "$lib/utils/cache";

const cache = cacheFactory();

export async function getWorkshopItem(id: string): Promise<PublishedFileDetails> {
	return cache(id, async () => {
		const body = new URLSearchParams({
			itemcount: "1",
			"publishedfileids[0]": id,
			includevotes: "true",
			includeadditionalpreviews: "true",
			key: STEAM_API_KEY
		});

		const res = await fetch("https://api.steampowered.com/IPublishedFileService/GetDetails/v1/?" + body, {
			method: "GET"
		});

		const item: PublishedFileDetails = (await res.json()).response.publishedfiledetails[0];

		// Steam still returns an entry for items that don't exist, 1 is the only successful result
		if (item.result !== 1) throw new Error(`Steam returned result ${item.result} for workshop item ${id}`);

		return item;
	});
}