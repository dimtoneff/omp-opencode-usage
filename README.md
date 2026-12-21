# omp-opencode-usage

An omp extension that shows the OpenCode Go usage limits for the model you are currently using. When the active model is an OpenCode Go model, it renders a small widget above the editor with the 5-hour rolling window, the weekly window and the monthly window, each as a 28-cell bar with the percent used and a countdown to its reset. The API key is resolved from omp's own model registry for the current session, usage is polled every five minutes by default, and a `/opencode` command toggles the panel, forces a refresh and changes the poll interval. The extension is entirely self-contained: `index.ts` wires lifecycle and state, `usage.ts` talks to the usage endpoint, and `panel.ts` renders the lines.

## Features

- Appears only when the active model is an OpenCode Go model: provider `opencode-go` (case-insensitive), or a first-party `opencode.ai` base URL whose path is `/inference/go` or `/zen/go` (with anything below it).
- Widget `opencode.usage` placed above the editor (`placement: "aboveEditor"`), capped at 8 lines.
- Three rows, in order: `5 hours` (rolling), `weekly`, `monthly`. Each row is a label padded to 7 characters, a 28-cell bar, a right-aligned 4-character percentage, and an optional suffix.
- Bar color by usage: green below 70%, yellow at 70% or more, red at 90% or more or when the window reports `rate-limited`. Filled cells use the color, empty cells are dimmed.
- Suffix shows `resets in <duration>`, `resets now` once the reset time has passed, or `rate limited` (with the reset countdown appended when known).
- Shows `loading usage…` while the first fetch runs, and `usage unavailable` plus a sanitized error line when there is no usage to show.
- Model changes are detected on a 1-second check, so switching to or away from an OpenCode Go model shows or hides the panel and clears stale usage.
- Every request has a 10-second timeout and is aborted when the panel is hidden, the model changes, or a forced refresh starts; late results from a superseded request are discarded.
- Errors never contain the API key, raw response body or headers. Server messages are redacted against the key, stripped of ANSI escapes and control characters, and capped at 160 characters.
- Panel visibility, poll interval and the toggle survive branching: state is read back from the session branch, stopping at a `reset_boundary`.

## Commands / Usage

`/opencode` is registered with prefix-filtered argument completion over its subcommands.

| Command | Behavior |
| --- | --- |
| `/opencode` | Toggles the panel on or off and persists the new value. |
| `/opencode on` | Turns the panel on. |
| `/opencode off` | Turns the panel off and aborts any in-flight request. |
| `/opencode refresh` | Forces a refresh now, aborting the current request and starting a new one. Warns `OpenCode panel is only shown with an OpenCode Go model while on` when the panel is off or the model is not an OpenCode Go model; otherwise notifies `Refreshing OpenCode usage`. |
| `/opencode interval` | Reports the current interval as `OpenCode refresh interval: <duration>`. |
| `/opencode interval <seconds>` | Sets the poll interval (5 to 86400 seconds), persists it, restarts the timers and notifies the new interval. Out of range warns `Refresh interval must be between 5 and 86400 seconds`; a non-numeric argument warns `Usage: /opencode interval <seconds>`. |

Any other argument warns `Usage: /opencode [on|off|refresh|interval <seconds>]`. Toggling notifies `OpenCode panel: on` or `OpenCode panel: off`, with ` (visible when an OpenCode Go model is active)` appended when enabling while the current model is not an OpenCode Go model. Outside the main TUI (subagents, non-TUI modes) the command does nothing except warn `OpenCode panel is only available in the TUI` when a UI exists.

The autocomplete entry for `opencode` is decorated with `OpenCode: on` or `OpenCode: off` as its description and `on`/`off` as its state.

## Installation

This is a source-linked omp extension, so link the directory instead of installing a package:

```bash
omp plugin link <path-to-omp-opencode-usage>
```

`package.json` declares it via `"omp": { "extensions": ["./index.ts"] }`, so omp loads the TypeScript entry directly. Restart omp (or start a new session) after linking, and have an OpenCode Go model active with a resolvable API key.

## Configuration & State

There are no environment variables and no settings file. State lives in the session branch and in the extension's closure.

- Persisted entry: a custom entry of type `opencode-usage.enabled` holding `{ enabled, pollMs }`, appended with `pi.appendEntry` whenever the toggle or interval changes.
- Restore rules: the branch is scanned backwards; the first matching entry wins, and a `reset_boundary` stops the scan and restores the defaults. Invalid or non-finite `pollMs` values outside 5s-24h fall back to the default.
- Defaults: `enabled: true`, `pollMs: 300000` (5 minutes). Because a reset boundary restores defaults, `/clear` turns the panel back on and resets the interval to 5 minutes.
- If saving fails, the in-memory change is kept for the session, a warning is shown and `pi.logger.warn` records the failure.
- Credentials: the key comes from `ctx.modelRegistry.getApiKey(model, sessionId)` for the current session. OpenCode's own credential stores are not read. If no key is available the panel shows `no OpenCode Go API key configured` and no request is made.
- Timers: a 1-second model check interval, and a poll interval that only refreshes while the panel is visible. Each timer remembers the context that created it and is cleared through that context's `clearTimer`.

## Usage endpoint and response contract

- Endpoint: `GET https://opencode.ai/zen/go/v1/usage` for first-party hosts. For any other base URL, the origin plus path is used, with trailing slashes and a trailing `/v1` removed, and `/v1/usage` appended (for example `https://proxy.example.com/api/v1/` becomes `https://proxy.example.com/api/v1/usage`).
- URL policy: an empty or missing base URL uses the canonical endpoint. A non-empty value must parse as a URL, or the error is `invalid OpenCode base URL`. It must be HTTPS, or HTTP on a loopback host (`localhost`, `127.0.0.1`, `[::1]`, `::1`), or the error is `OpenCode base URL must use https`. Any `opencode.ai` host maps to the canonical endpoint regardless of the model's path.
- Request headers: `accept: application/json`, `authorization: Bearer <api key>`, `user-agent: omp-opencode-usage/1.0.0`, and `x-opencode-session: <session id>` (the session id, or `omp-opencode-usage` when none is available). Redirects are refused (`redirect: "error"`).
- Response: a JSON object with a `usage` object containing `rolling`, `weekly` and `monthly`. Each window must have a finite `percent` between 0 and 100, a `status` of exactly `ok` or `rate-limited`, and a `resetsAt` ISO timestamp parseable by `Date.parse`. All three are required; anything missing or malformed yields `invalid OpenCode usage response`. Extra fields are ignored.

## Error handling

- `401` becomes `invalid OpenCode Go API key`; `403` becomes `OpenCode Go subscription required`. Neither includes the response body.
- Other non-2xx responses become `HTTP <status>`, with `: <message>` appended only when the body is JSON with a string `error.message`, after redaction against the key and sanitization to 160 characters.
- Network failures, refused redirects and non-syntax body read failures become `cannot reach OpenCode`.
- A request that exceeds 10 seconds renders `request timed out`.
- Aborts propagate the signal's reason and are not shown as panel errors.
- Only messages matching the extension's own safe error shapes are displayed; anything else is shown as `cannot reach OpenCode`. A failed fetch keeps the last known usage on screen.

## Architecture

| File | Responsibility |
| --- | --- |
| `package.json` | Plugin manifest: name, version, private flag and the `omp.extensions` entry pointing at `./index.ts`. |
| `index.ts` | Extension entry point: registers the `opencode` command, the autocomplete decorator and the session lifecycle handlers; owns the state machine (visibility, generation-based request invalidation, queueing of one follow-up routine poll), the timers, persistence and the fetch orchestration with timeout and abort. |
| `usage.ts` | OpenCode Go model detection, base-URL to usage-URL mapping, server text sanitization and key redaction, the HTTP request, strict response normalization and error mapping. |
| `panel.ts` | Pure rendering: duration formatting, reset countdown text, the colored 28-cell bar rows and the line assembly capped at 8 lines. |

## Development

Bundle the entry to check it compiles:

```bash
bun build index.ts --target=bun
```

The extension has no build step for use: omp loads `index.ts` directly through the manifest. `panel.ts` and `usage.ts` are pure modules with no omp imports, so they can be exercised standalone with a small harness (for example a stubbed `globalThis.fetch` for `fetchOpenCodeGoUsage`, or a fixed `now` for `buildPanelLines`). `index.ts` depends on the `@oh-my-pi/pi-coding-agent` types `ExtensionAPI` and `ExtensionContext`.

Extension hooks and omp APIs used: `pi.registerCommand` (with `getArgumentCompletions`), `pi.on` for `session_start`, `session_switch`, `session_branch`, `session_tree`, `session_clear` and `session_shutdown`, `pi.appendEntry`, `pi.logger`, `ctx.ui.setWidget` / `notify` / `addAutocompleteProvider`, `ctx.setInterval` / `setTimeout` / `clearTimer`, `ctx.models.current()`, `ctx.modelRegistry.getApiKey` / `getProviderBaseUrl`, and `ctx.sessionManager.getSessionId` / `getBranch`.
