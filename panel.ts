import { sanitizeServerText, type OpenCodeGoUsage } from "./usage";

const BAR_WIDTH = 28;
const MAX_LINES = 8;
const MAX_TEXT = 160;

const RESET = "\x1b[0m";
const BOLD = "\x1b[1m";
const DIM = "\x1b[2m";
const GREEN = "\x1b[32m";
const YELLOW = "\x1b[33m";
const RED = "\x1b[31m";

const FILLED = "█";
const EMPTY = "░";

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

export function formatDuration(ms: number): string {
	if (!Number.isFinite(ms) || ms <= 0) return "0s";
	if (ms < 60_000) return `${Math.round(ms / 1_000)}s`;
	if (ms < HOUR_MS) return `${Math.round(ms / 60_000)}m`;
	const days = Math.floor(ms / DAY_MS);
	const hours = Math.floor((ms % DAY_MS) / HOUR_MS);
	if (days >= 1) return hours === 0 ? `${days}d` : `${days}d${hours}h`;
	const minutes = Math.floor((ms % HOUR_MS) / 60_000);
	return minutes === 0 ? `${hours}h` : `${hours}h${minutes}m`;
}

export function untilReset(resetsAt: number | undefined, now: number): string {
	if (typeof resetsAt !== "number" || !Number.isFinite(resetsAt)) return "";
	const remaining = resetsAt - now;
	if (!Number.isFinite(remaining) || remaining <= 0) return "resets now";
	return `resets in ${formatDuration(remaining)}`;
}

function renderRow(label: string, window: OpenCodeGoUsage["rolling"], now: number): string {
	const pct = Number.isFinite(window.percent) ? Math.min(100, Math.max(0, window.percent)) : 0;
	const fill = Math.round((pct / 100) * BAR_WIDTH);
	const color = window.limited || pct >= 90 ? RED : pct >= 70 ? YELLOW : GREEN;
	const bar = `${color}${FILLED.repeat(fill)}${DIM}${EMPTY.repeat(BAR_WIDTH - fill)}${RESET}`;
	const percentText = `${Math.round(pct)}%`.padStart(4);
	const resetText = untilReset(window.resetsAt, now);
	const suffix = window.limited
		? resetText
			? `rate limited · ${resetText}`
			: "rate limited"
		: resetText;
	const suffixPart = suffix ? `   ${suffix}` : "";
	return `${label.padEnd(7)} ${bar} ${percentText}${suffixPart}`;
}

export function buildPanelLines(
	state: { usage?: OpenCodeGoUsage; loading: boolean; error?: string },
	now: number,
): string[] {
	const header = `${BOLD}OpenCode Go${RESET}  ·  ${BOLD}Limits${RESET}`;
	const subtitle = `${DIM}When your Go usage resets${RESET}`;
	const errorText = state.error ? sanitizeServerText(state.error, MAX_TEXT) : "";
	const usage = state.usage;

	if (!usage) {
		const lines = [header, subtitle];
		if (state.loading) lines.push(`${DIM}loading usage…${RESET}`);
		else {
			lines.push(`${DIM}usage unavailable${RESET}`);
			if (errorText) lines.push(`${DIM}${errorText}${RESET}`);
		}
		return lines.slice(0, MAX_LINES);
	}

	const lines = [
		header,
		subtitle,
		"",
		renderRow("5 hours", usage.rolling, now),
		renderRow("weekly", usage.weekly, now),
		renderRow("monthly", usage.monthly, now),
	];
	if (errorText) lines.push("", `${DIM}${errorText}${RESET}`);
	return lines.slice(0, MAX_LINES);
}
