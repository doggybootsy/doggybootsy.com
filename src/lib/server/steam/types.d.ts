
export interface PublishedFileDetails {
	publishedfileid: string;
	result: number;

	creator: string;
	creator_app_id: number;
	consumer_app_id: number;
	consumer_appid?: number;
	app_name?: string;

	filename: string;
	file_size: number;
	file_url: string;

	hcontent_file: string;
	hcontent_preview: string;

	title: string;
	file_description: string;

	time_created: number;
	time_updated: number;

	visibility: number;
	banned: number;
	ban_reason: string;

	subscriptions: number;
	favorited: number;
	followers: number;
	lifetime_subscriptions: number;
	lifetime_favorited: number;
	lifetime_followers: number;
	views: number;
	num_comments_public?: number;

	preview_url: string;

	tags: {
		tag: string;
		display_name?: string;
		adminonly?: boolean;
	}[];

	vote_data?: {
		score: number;
		votes_up: number;
		votes_down: number;
	};

	previews?: {
		previewid: string;
		sortorder: number;
		/** Missing on videos */
		url?: string;
		filename?: string;
		youtubevideoid?: string;
		/** 0 = image, 1 = youtube video */
		preview_type: number;
	}[];

	children?: {
		publishedfileid: string;
		sortorder: number;
		file_type: number;
	}[];

	kvtags?: Record<string, string>;
}

export interface SteamPlayer {
	steamid: string;
	personaname: string;
	profileurl: string;
	avatar: string;
	avatarmedium: string;
	avatarfull: string;
	personastate: number;
	communityvisibilitystate: number;
	profilestate?: number;
	lastlogoff?: number;
	commentpermission?: number;
	realname?: string;
	primaryclanid?: string;
	timecreated?: number;
	loccountrycode?: string;
	locstatecode?: string;
	loccityid?: number;
}