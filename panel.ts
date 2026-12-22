import { truncate, visibleWidth } from "@oh-my-pi/pi-tui/text/width";
import { deepSeekBadge } from "./deepseek";
import { sanitizeServerText, type OpenCodeGoUsage } from "./usage";

export type PanelSize = "compact" | "normal" | "large";
export type PanelAlign = "left" | "right";

const NORMAL_BAR_WIDTH = 28;
const LARGE_BAR_WIDTH = 30;
const MAX_LINES = 10;
const MAX_TEXT = 160;

const RESET = "\x1b[0m";
const BOLD = "\x1b[1m";
const DIM = "\x1b[2m";
const GREEN = "\x1b[32m";
const YELLOW = "\x1b[33m";
const RED = "\x1b[31m";
const ORANGE = "\x1b[38;5;208m";
const CYAN = "\x1b[36m";

const FILLED = "█";
const EMPTY = "░";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

export function alignPanelLines(lines: string[], columns: number, align: PanelAlign): string[] {
	if (align === "left") return lines;
	const meterWidth = lines.reduce(
		(widest, line) => (line.includes("█") || line.includes("░") ? Math.max(widest, visibleWidth(line)) : widest),
		0,
	);
	const meterPad = Math.max(0, columns - meterWidth);
	return lines.map((line) => {
		if (line === "") return line;
		if (line.includes("█") || line.includes("░")) return " ".repeat(meterPad) + line;
		const pad = columns - visibleWidth(line);
		return pad > 0 ? " ".repeat(pad) + line : line;
	});
}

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

export function formatUsageDate(resetsAt: number | undefined, now: number): string {
	const date = new Date(resetsAt ?? Number.NaN);
	if (Number.isNaN(date.getTime())) return "";
	const label = `${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}`;
	return date.getUTCFullYear() === new Date(now).getUTCFullYear()
		? label
		: `${label}, ${date.getUTCFullYear()}`;
}

export function usageGapColor(renewalAt: number, limitAt: number): string {
	const gapDays = Math.floor(renewalAt / DAY_MS) - Math.floor(limitAt / DAY_MS);
	if (gapDays < 3) return GREEN;
	if (gapDays < 7) return CYAN;
	if (gapDays < 14) return YELLOW;
	if (gapDays < 21) return ORANGE;
	return RED;
}

function previousMonth(at: number): number {
	const date = new Date(at);
	const day = date.getUTCDate();
	date.setUTCDate(1);
	date.setUTCMonth(date.getUTCMonth() - 1);
	const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
	date.setUTCDate(Math.min(day, lastDay));
	return date.getTime();
}

function projectedLimitAt(percent: number, resetsAt: number, now: number): number | undefined {
	if (!Number.isFinite(percent) || percent <= 0 || percent >= 100) return undefined;
	const elapsed = now - previousMonth(resetsAt);
	if (!Number.isFinite(elapsed) || elapsed <= 0) return undefined;
	return now + ((100 - percent) * elapsed) / percent;
}

function renderUsageLine(usage: OpenCodeGoUsage, now: number, size: PanelSize): string | undefined {
	const renewalAt = usage.monthly.resetsAt;
	if (typeof renewalAt !== "number" || !Number.isFinite(renewalAt)) return undefined;
	const renewalLabel = formatUsageDate(renewalAt, now);
	if (!renewalLabel) return undefined;
	const reached = usage.monthly.limited || usage.monthly.percent >= 100;
	const projected = reached ? undefined : projectedLimitAt(usage.monthly.percent, renewalAt, now);
	const limitAt = projected !== undefined && projected < renewalAt ? projected : undefined;
	const limitLabel = limitAt === undefined ? "" : formatUsageDate(limitAt, now);
	const color = reached ? RED : limitAt === undefined ? GREEN : usageGapColor(renewalAt, limitAt);
	const label = size === "compact" ? "OC · Go ·" : "OpenCode · Go · usage";
	const gap = size === "compact" ? " " : "  ";
	const detail = reached
		? `Renews ${renewalLabel}  ·  Limit reached`
		: limitLabel
			? `Renews ${renewalLabel}  ·  Hits the limit ${limitLabel}`
			: `Renews ${renewalLabel}`;
	return `${BOLD}${label}${RESET}${gap}${color}${detail}${RESET}`;
}

function renderRow(
	label: string,
	window: OpenCodeGoUsage["rolling"],
	now: number,
	size: PanelSize,
): string {
	const pct = Number.isFinite(window.percent) ? Math.min(100, Math.max(0, window.percent)) : 0;
	const width = size === "large" ? LARGE_BAR_WIDTH : NORMAL_BAR_WIDTH;
	const fill = Math.round((pct / 100) * width);
	const color = window.limited || pct >= 90 ? RED : pct >= 70 ? YELLOW : GREEN;
	const bar = `${color}${FILLED.repeat(fill)}${DIM}${EMPTY.repeat(width - fill)}${RESET}`;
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

function boxPanel(lines: string[], width?: number): string[] {
	const widest = lines.reduce((max, line) => Math.max(max, visibleWidth(line)), 0);
	const labelWidth = visibleWidth(lines[0] ?? "");
	const cap =
		typeof width === "number" && Number.isFinite(width)
			? Math.max(6, Math.floor(width))
			: Number.POSITIVE_INFINITY;
	// The top border spends 5 cells on "╭─ ", " " and "╮", so the box must be at least
	// labelWidth + 5 wide or the label (header plus badge) gets truncated away.
	const boxWidth = Math.min(Math.max(widest + 4, labelWidth + 5), cap);
	const inner = Math.max(0, boxWidth - 4);
	const label = truncate(lines[0] ?? "", Math.max(0, boxWidth - 5), "…");
	const dashes = Math.max(0, boxWidth - 5 - visibleWidth(label));
	const top = `${DIM}╭─ ${RESET}${label}${DIM} ${"─".repeat(dashes)}╮${RESET}`;
	const body = lines.slice(1).map((line) => {
		const text = truncate(line, inner, "…");
		const pad = Math.max(0, inner - visibleWidth(text));
		return `${DIM}│${RESET} ${text}${" ".repeat(pad)} ${DIM}│${RESET}`;
	});
	const bottom = `${DIM}╰${"─".repeat(Math.max(0, boxWidth - 2))}╯${RESET}`;
	return [top, ...body, bottom];
}

function withDeepSeekBadge(lines: string[], now: number): string[] {
	if (lines.length === 0) return [deepSeekBadge(now)];
	return [`${lines[0]}${deepSeekBadge(now)}`, ...lines.slice(1)];
}

export function buildPanelLines(
	state: { usage?: OpenCodeGoUsage; loading: boolean; error?: string },
	now: number,
	size: PanelSize = "normal",
	width?: number,
): string[] {
	const header = `${BOLD}OpenCode Go${RESET}  ·  ${BOLD}Limits${RESET}`;
	const subtitle = `${DIM}When your Go usage resets${RESET}`;
	const errorText = state.error ? sanitizeServerText(state.error, MAX_TEXT) : "";
	const usage = state.usage;

	if (!usage) {
		const lines = size === "compact" ? [] : size === "large" ? [header, subtitle] : [header];
		if (state.loading) lines.push(`${DIM}loading usage…${RESET}`);
		else {
			lines.push(`${DIM}usage unavailable${RESET}`);
			if (errorText) lines.push(`${DIM}${errorText}${RESET}`);
		}
		return boxPanel(withDeepSeekBadge(lines, now).slice(0, MAX_LINES - 1), width);
	}

	const usageLine = renderUsageLine(usage, now, size);
	const rows = [
		renderRow("5 hours", usage.rolling, now, size),
		renderRow("weekly", usage.weekly, now, size),
		renderRow("monthly", usage.monthly, now, size),
	];
	const lines =
		size === "compact"
			? [...(usageLine ? [usageLine] : []), ...rows]
			: size === "large"
				? [header, subtitle, ...(usageLine ? [usageLine] : []), "", ...rows]
				: [header, ...(usageLine ? [usageLine] : []), "", ...rows];
	if (errorText) {
		if (size === "compact") lines.push(`${DIM}${errorText}${RESET}`);
		else lines.push("", `${DIM}${errorText}${RESET}`);
	}
	return boxPanel(withDeepSeekBadge(lines, now).slice(0, MAX_LINES - 1), width);
}
