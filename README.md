# omp-opencode-usage

OpenCode Go usage panel for the active model. While an OpenCode Go model is active, the panel sits above the editor and shows the 5-hour, weekly and monthly limits, each with a bar, the percent used and a reset countdown.

`omp` is oh-my-pi, and this is a plugin for it.

![OpenCode Go usage panel](assets/panel.png)

Bars are green below 70%, yellow from 70%, and red from 90% or when a window is rate limited:

```
weekly  ████████████████████████████ 100%   rate limited · resets in 1h
```

## Commands

| Command | What it does |
| --- | --- |
| `/opencode` | Toggle the panel. |
| `/opencode on` | Show the panel. |
| `/opencode off` | Hide the panel. |
| `/opencode refresh` | Refresh now. |
| `/opencode interval <seconds>` | Set the poll interval, from 5 to 86400. |
| `/opencode size` | Pick the panel size with a live preview. |
| `/opencode align [left\|right]` | Position the panel; `right` is the default. |

The panel polls every 5 minutes by default. The panel size and alignment are saved for the user and restored on restart; the toggle and interval persist per session branch.

Panel size is `normal` by default. `compact` keeps standard text and bars but drops the header; `large` keeps the subtitle and widens the bars to 30 cells. The panel is right-aligned by default; `/opencode align left` moves it to the left edge.

## Install

```bash
omp plugin link <path-to-omp-opencode-usage>
```

## Panel preview

```
╭─ OpenCode Go  ·  Limits ────────────────────────────────────────────╮
│ OpenCode · Go · usage  Renews Jan 2, 2027  ·  Hits the limit Dec 26 │
│                                                                     │
│ 5 hours █░░░░░░░░░░░░░░░░░░░░░░░░░░░   5%   resets in 4h11m         │
│ weekly  ████░░░░░░░░░░░░░░░░░░░░░░░░  16%   resets in 5d20h         │
│ monthly ███████████████████████░░░░░  81%   resets in 10d20h        │
╰─────────────────────────────────────────────────────────────────────╯
```
