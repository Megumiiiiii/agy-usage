# AGY Token Usage

A lightweight, zero-dependency **Antigravity UI Plugin** that tracks and visualizes your **all-time local token usage** across all Antigravity conversations — styled with a frosted **Pink Sakura** (Light & Dark) theme.

> [!NOTE]
> **Personal Project / Personal Use**
> Built as a personal utility for Antigravity and shared as-is under the MIT License.

## Features

- **100% Local & Exact** — Parses `input_tokens`, `cache_read_tokens`, `output_tokens`, `model`, and timestamps directly from `~/.gemini/antigravity/brain/*/.system_generated/logs/transcript.jsonl`. No cloud services, no telemetry, no external npm dependencies.
- **Time Range Filters** — Switch seamlessly between `All Time`, `30d`, `7d`, and `Today`.
- **Daily Token Timeline** — Interactive SVG stacked bar chart (Cache Read, Input, Output) with hover details.
- **Model Breakdown** — Exact token totals, turns, and cache hit rate per model.
- **Top Conversations** — Ranked list of your heaviest conversations with exact token splits.
- **Pink Sakura Theme** — Adapts automatically to Light & Dark mode with frosted glass surfaces and a custom Sakura SVG icon.

## Install

Clone directly into your Antigravity plugins directory:

### Windows (PowerShell)
```powershell
git clone https://github.com/Megumiiiiii/agy-usage.git "$env:USERPROFILE\.gemini\config\plugins\agy-usage"
```

### macOS / Linux
```bash
git clone https://github.com/Megumiiiiii/agy-usage.git ~/.gemini/config/plugins/agy-usage
```

Then restart/reload Antigravity and open **AGY Token Usage** from the sidecar panel menu in the top-right corner.

## License

MIT — see [LICENSE](LICENSE).
