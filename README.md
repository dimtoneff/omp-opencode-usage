# omp-opencode-usage

OpenCode Go usage panel for the active model. While an OpenCode Go model is active, the panel sits above the editor and shows the 5-hour, weekly and monthly limits, each with a bar, the percent used and a reset countdown.

```
OpenCode Go  ·  Limits
When your Go usage resets

5 hours █░░░░░░░░░░░░░░░░░░░░░░░░░░░   2%   resets in 5h
weekly  ███░░░░░░░░░░░░░░░░░░░░░░░░░  11%   resets in 6d14h
monthly ██████████████████████░░░░░░  78%   resets in 30d13h
```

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

The panel polls every 5 minutes by default. The toggle and interval persist per session branch, and `/clear` restores both defaults.

## Install

```bash
omp plugin link <path-to-omp-opencode-usage>
```
