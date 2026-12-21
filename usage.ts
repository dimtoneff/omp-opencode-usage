export interface OpenCodeGoWindow {
	percent: number;
	resetsAt: number;
	limited: boolean;
}

export interface OpenCodeGoUsage {
	rolling: OpenCodeGoWindow;
	weekly: OpenCodeGoWindow;
	monthly: OpenCodeGoWindow;
}

const CANONICAL_USAGE_URL = "https://opencode.ai/zen/go/v1/usage";
const USER_AGENT = "omp-opencode-usage/1.0.0";
const MAX_SERVER_TEXT = 160;
const OPENCODE_DOMAIN = "opencode.ai";
const LOOPBACK_HOSTS: Record<string, true> = {
	localhost: true,
	"127.0.0.1": true,
	"[::1]": true,
	"::1": true,
};

const ANSI_ESCAPE = /\u001B(?:\[[0-?]*[ -/]*[@-~]|\][^\u0007\u001B]*(?:\u0007|\u001B\\)|[@-_])/g;
const CONTROL_CHARS = /[\u0000-\u001F\u007F-\u009F]/g;
const GO_PATHS = ["/inference/go", "/zen/go"];

export function isOpenCodeGoModel(
	model: { provider?: string; baseUrl?: string } | null | undefined,
): boolean {
	if (!model) return false;
	if (typeof model.provider === "string" && model.provider.trim().toLowerCase() === "opencode-go") {
		return true;
	}
	if (typeof model.baseUrl !== "string" || model.baseUrl.trim() === "") return false;
	let parsed: URL;
	try {
		parsed = new URL(model.baseUrl);
	} catch {
		return false;
	}
	const hostname = parsed.hostname.toLowerCase();
	if (hostname !== OPENCODE_DOMAIN && !hostname.endsWith(`.${OPENCODE_DOMAIN}`)) return false;
	const pathname = parsed.pathname.toLowerCase();
	return GO_PATHS.some((path) => pathname === path || pathname.startsWith(`${path}/`));
}

export function openCodeGoUsageUrl(baseUrl?: string): string {
	if (baseUrl === undefined || baseUrl === "") return CANONICAL_USAGE_URL;
	let parsed: URL;
	try {
		parsed = new URL(baseUrl.trim());
	} catch {
		throw new Error("invalid OpenCode base URL");
	}
	const hostname = parsed.hostname.toLowerCase();
	const loopback = LOOPBACK_HOSTS[hostname] === true;
	if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && loopback)) {
		throw new Error("OpenCode base URL must use https");
	}
	if (hostname === OPENCODE_DOMAIN || hostname.endsWith(`.${OPENCODE_DOMAIN}`)) {
		return CANONICAL_USAGE_URL;
	}
	const root = `${parsed.origin}${parsed.pathname}`
		.replace(/\/+$/, "")
		.replace(/\/v1$/i, "");
	return `${root}/v1/usage`;
}

export function sanitizeServerText(text: unknown, max = MAX_SERVER_TEXT): string {
	if (typeof text !== "string") return "";
	const cleaned = text
		.replace(ANSI_ESCAPE, " ")
		.replace(CONTROL_CHARS, " ")
		.replace(/\s+/g, " ")
		.trim();
	const limit = Number.isFinite(max) ? Math.max(0, Math.floor(max)) : MAX_SERVER_TEXT;
	return cleaned.length > limit ? cleaned.slice(0, limit) : cleaned;
}

export function redactSecret(text: string, apiKey: string): string {
	if (typeof apiKey !== "string" || apiKey === "") return text;
	return text.split(apiKey).join("[redacted]");
}

export async function fetchOpenCodeGoUsage(options: {
	baseUrl?: string;
	apiKey: string;
	sessionId: string;
	signal?: AbortSignal;
}): Promise<OpenCodeGoUsage> {
	const { apiKey, sessionId, signal } = options;
	const url = openCodeGoUsageUrl(options.baseUrl);
	const response = await request(url, apiKey, sessionId, signal);

	let body: unknown;
	try {
		body = await response.json();
	} catch (error) {
		if (signal?.aborted) throw signal.reason ?? error;
		if (!(error instanceof SyntaxError)) throw new Error("cannot reach OpenCode");
		body = undefined;
	}
	if (signal?.aborted) throw signal.reason ?? new DOMException("The operation was aborted.", "AbortError");

	if (response.status === 401) throw new Error("invalid OpenCode Go API key");
	if (response.status === 403) throw new Error("OpenCode Go subscription required");
	if (!response.ok) throw new Error(`HTTP ${response.status}${errorDetail(body, apiKey)}`);
	if (typeof body !== "object" || body === null || Array.isArray(body)) {
		throw new Error("invalid OpenCode usage response");
	}
	const usage = "usage" in body ? body.usage : undefined;
	if (typeof usage !== "object" || usage === null || Array.isArray(usage)) {
		throw new Error("invalid OpenCode usage response");
	}
	return {
		rolling: normalizeWindow("rolling" in usage ? usage.rolling : undefined),
		weekly: normalizeWindow("weekly" in usage ? usage.weekly : undefined),
		monthly: normalizeWindow("monthly" in usage ? usage.monthly : undefined),
	};
}

async function request(url: string, apiKey: string, sessionId: string, signal?: AbortSignal) {
	try {
		return await fetch(url, {
			method: "GET",
			headers: {
				accept: "application/json",
				authorization: `Bearer ${apiKey}`,
				"user-agent": USER_AGENT,
				"x-opencode-session": sessionId,
			},
			signal,
			redirect: "error",
		});
	} catch (error) {
		if (signal?.aborted) throw signal.reason ?? error;
		throw new Error("cannot reach OpenCode");
	}
}

function errorDetail(body: unknown, apiKey: string): string {
	if (typeof body !== "object" || body === null || Array.isArray(body) || !("error" in body)) {
		return "";
	}
	const error = body.error;
	if (typeof error !== "object" || error === null || !("message" in error)) return "";
	const message = error.message;
	if (typeof message !== "string") return "";
	const sanitized = sanitizeServerText(redactSecret(message, apiKey), MAX_SERVER_TEXT);
	return sanitized === "" ? "" : `: ${sanitized}`;
}

function normalizeWindow(value: unknown): OpenCodeGoWindow {
	if (typeof value !== "object" || value === null || Array.isArray(value)) {
		throw new Error("invalid OpenCode usage response");
	}
	const percent = "percent" in value ? value.percent : undefined;
	const status = "status" in value ? value.status : undefined;
	const resetsAt = "resetsAt" in value ? value.resetsAt : undefined;
	if (typeof percent !== "number" || !Number.isFinite(percent) || percent < 0 || percent > 100) {
		throw new Error("invalid OpenCode usage response");
	}
	if (status !== "ok" && status !== "rate-limited") {
		throw new Error("invalid OpenCode usage response");
	}
	if (typeof resetsAt !== "string") throw new Error("invalid OpenCode usage response");
	const resetTime = Date.parse(resetsAt);
	if (!Number.isFinite(resetTime)) throw new Error("invalid OpenCode usage response");
	return { percent, resetsAt: resetTime, limited: status === "rate-limited" };
}
