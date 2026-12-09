// Sends alerts through Expo's push service, which forwards them to Firebase on Android.

import { USER_AGENT } from "./upstream.ts";

const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
export const PUSH_TOKEN = /^Expo(?:nent)?PushToken\[[A-Za-z0-9_-]{10,80}\]$/;

export interface PushMessage {
	title: string;
	body: string;
	data?: Record<string, unknown>;
}

/** Sends one alert to each token through Expo, which forwards it to Firebase. Returns Expo's per-token result. */
/** Sends one alert per token: the same message to all, or one message for each token in order. */
export async function sendPush(tokens: string[], message: PushMessage | PushMessage[]) {
	const response = await fetch(EXPO_PUSH_URL, {
		body: JSON.stringify(
			tokens.map((to, index) => ({
				...(Array.isArray(message) ? message[index] : message),
				channelId: "alerts",
				priority: "high",
				sound: null,
				to,
			})),
		),
		headers: {
			accept: "application/json",
			"content-type": "application/json",
			"user-agent": USER_AGENT,
		},
		method: "POST",
	});
	const result = (await response.json().catch(() => null)) as {
		data?: { status: "ok" | "error"; message?: string; details?: { error?: string } }[];
	} | null;
	if (!response.ok || !result?.data) {
		throw new Error(`Expo push returned ${response.status}`);
	}
	return result.data;
}
