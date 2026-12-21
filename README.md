# omp-opencode-usage

An omp extension that shows the OpenCode Go usage limits for the active model. When that model is an OpenCode Go model, the extension draws a panel above the editor with the 5-hour rolling window, the weekly window and the monthly window. Each window is a 28-cell bar with the percent used and a countdown to its reset. The extension resolves the API key from omp's model registry for the current session, polls every five minutes by default, and adds an `/opencode` command to toggle the panel, force a refresh and change the poll interval.

## Install

This is a source-linked omp extension. Link the directory instead of installing a package:

```bash
omp plugin link <path-to-omp-opencode-usage>
```

`package.json` declares the entry with `"omp": { "extensions": ["./index.ts"] }`, so omp loads the TypeScript file directly. Restart omp or start a new session after linking. Activate an OpenCode Go model with a resolvable API key to see the panel.

## Commands

`/opencode` registers with prefix-filtered completion over its subcommands.

| Command | Behavior |
| --- | --- |
| `/opencode` | Toggles the panel and persists the new value. |
| `/opencode on` | Shows the panel. |
| `/opencode off` | Hides the panel and aborts any in-flight request. |
| `/opencode refresh` | Forces a refresh now, aborting the current request and starting a new one. |
| `/opencode interval` | Reports the current interval as `OpenCode refresh interval: <duration>`. |
| `/opencode interval <seconds>` | Sets the poll interval, persists it, restarts the timers and reports the new interval. |

`/opencode refresh` warns `OpenCode panel is only shown with an OpenCode Go model while on` when the panel is off or the model is not an OpenCode Go model. Otherwise it notifies `Refreshing OpenCode usage`.

`/opencode interval <seconds>` accepts 5 to 86400 seconds. Out of range warns `Refresh interval must be between 5 and 86400 seconds`. A non-numeric argument warns `Usage: /opencode interval <seconds>`.

Any other argument warns `Usage: /opencode [on|off|refresh|interval <seconds>]`.

Toggling notifies `OpenCode panel: on` or `OpenCode panel: off`. Enabling while the current model is not an OpenCode Go model appends ` (visible when an OpenCode Go model is active)`.

Outside the main TUI, such as in a subagent or a non-TUI mode, the command does nothing. It warns `OpenCode panel is only available in the TUI` only when a UI exists.

The autocomplete entry for `opencode` shows `OpenCode: on` or `OpenCode: off` as its description and `on` or `off` as its state.

## Configuration and state

There are no environment variables and no settings file. State lives in the session branch and in the extension closure.

- Persisted entry: a custom entry of type `opencode-usage.enabled` holds `{ enabled, pollMs }`. `pi.appendEntry` writes it whenever the toggle or interval changes.
- Restore rules: the extension scans the branch backwards and the first matching entry wins. A `reset_boundary` stops the scan and restores the defaults. A `pollMs` that is missing, non-finite or outside 5s-24h falls back to the default.
- Defaults: `enabled: true` and `pollMs: 300000`, which is 5 minutes. `/clear` crosses a reset boundary, so it turns the panel on and resets the interval to 5 minutes.
- Save failure: the in-memory change stays for the session, a warning appears, and `pi.logger.warn` records the failure.
- Credentials: the key comes from `ctx.modelRegistry.getApiKey(model, sessionId)` for the current session. The extension never reads OpenCode's own credential stores. Without a key, the panel shows `no OpenCode Go API key configured` and makes no request.
- Timers: a 1-second model check, plus a poll timer that refreshes only while the panel is visible. Each timer remembers the context that created it and clears through that context's `clearTimer`.

## The panel

The panel uses the widget key `opencode.usage` with `placement: "aboveEditor"` and is capped at 8 lines.

- Header: `OpenCode Go · Limits`. Subtitle: `When your Go usage resets`.
- Rows, in order: `5 hours` for the rolling window, then `weekly`, then `monthly`.
- Row layout: the label padded to 7 characters, a 28-cell bar, a right-aligned 4-character percentage, then an optional suffix after three spaces.
- Bar color: green below 70%, yellow at 70% or more, red at 90% or more or when the window reports `rate-limited`. Filled cells use the color and empty cells are dimmed.
- Suffix: `resets in <duration>`, `resets now` once the reset time has passed, or `rate limited` with ` · <reset text>` appended when the reset time is known. Durations look like `5h`, `6d14h` or `30d13h`.
- Without usage: `loading usage…` while the first fetch runs. After a failure, `usage unavailable` plus a sanitized error line.
- With usage and an error: the rows stay and the error appears dimmed on a blank line. The 8-line cap still applies.
- Model changes are checked every second. Switching to or away from an OpenCode Go model shows or hides the panel and clears stale usage.
- Every request has a 10-second timeout. Hiding the panel, changing the model or forcing a refresh aborts it, and late results from a superseded request are discarded.

## Usage endpoint

- Endpoint: `GET https://opencode.ai/zen/go/v1/usage` for first-party hosts.
- Other base URLs: the extension takes the origin plus path, removes trailing slashes and a trailing `/v1`, then appends `/v1/usage`. For example, `https://proxy.example.com/api/v1/` becomes `https://proxy.example.com/api/v1/usage`.
- URL policy: an empty or missing base URL uses the canonical endpoint. Any other value must parse as a URL, or the error is `invalid OpenCode base URL`. It must use HTTPS, or HTTP on a loopback host (`localhost`, `127.0.0.1`, `[::1]`, `::1`), or the error is `OpenCode base URL must use https`. Any `opencode.ai` host maps to the canonical endpoint regardless of the model's path.
- Headers: `accept: application/json`, `authorization: Bearer <api key>`, `user-agent: omp-opencode-usage/1.0.0` and `x-opencode-session: <session id>`. The session id falls back to `omp-opencode-usage` when none is available. Redirects are refused with `redirect: "error"`.
- Response: a JSON object with a `usage` object that contains `rolling`, `weekly` and `monthly`. Each window needs a finite `percent` between 0 and 100, a `status` of exactly `ok` or `rate-limited`, and a `resetsAt` ISO timestamp that `Date.parse` accepts. All three windows are required. Extra fields are ignored.

## Error handling

- `401` becomes `invalid OpenCode Go API key` and `403` becomes `OpenCode Go subscription required`. Neither includes the response body.
- Other non-2xx responses become `HTTP <status>`. A `: <message>` suffix is added only when the body is JSON with a string `error.message`, after redaction against the key and sanitization to 160 characters.
- A malformed or incomplete success body becomes `invalid OpenCode usage response`.
- Network failures, refused redirects and non-syntax body read failures become `cannot reach OpenCode`.
- A request that exceeds 10 seconds shows `request timed out`.
- Aborts propagate the signal's reason and are not shown as panel errors.
- The panel displays only the extension's own safe error shapes. Anything else appears as `cannot reach OpenCode`. A failed fetch keeps the last known usage on screen.
- Errors never contain the API key, the raw response body or headers. Server messages are redacted against the key, stripped of ANSI escapes and control characters, and capped at 160 characters.

## Files

| File | Responsibility |
| --- | --- |
| `package.json` | Plugin manifest: name, version, private flag and the `omp.extensions` entry pointing at `./index.ts`. |
| `index.ts` | Extension entry point. Registers the `opencode` command, the autocomplete decorator and the session lifecycle handlers. Owns the state machine (visibility, generation-based request invalidation, queueing of one follow-up routine poll), the timers, persistence, and the fetch orchestration with timeout and abort. |
| `usage.ts` | OpenCode Go model detection, base-URL to usage-URL mapping, server text sanitization, key redaction, the HTTP request, strict response normalization and error mapping. |
| `panel.ts` | Pure rendering: duration formatting, reset countdown text, the colored 28-cell bar rows, and line assembly capped at 8 lines. |

## Development

Bundle the entry to check that it compiles:

```bash
bun build index.ts --target=bun
```

There is no build step for use, because omp loads `index.ts` directly through the manifest.

`panel.ts` and `usage.ts` have no omp imports, so a small harness can exercise them standalone. For example, stub `globalThis.fetch` for `fetchOpenCodeGoUsage`, or pass a fixed `now` to `buildPanelLines`. `index.ts` depends on the `@oh-my-pi/pi-coding-agent` types `ExtensionAPI` and `ExtensionContext`.

omp APIs used: `pi.registerCommand` with `getArgumentCompletions`, `pi.on` for `session_start`, `session_switch`, `session_branch`, `session_tree`, `session_clear` and `session_shutdown`, `pi.appendEntry`, `pi.logger`, `ctx.ui.setWidget`, `ctx.ui.notify` and `ctx.ui.addAutocompleteProvider`, `ctx.setInterval`, `ctx.setTimeout` and `ctx.clearTimer`, `ctx.models.current()`, `ctx.modelRegistry.getApiKey` and `ctx.modelRegistry.getProviderBaseUrl`, and `ctx.sessionManager.getSessionId` and `ctx.sessionManager.getBranch`.
