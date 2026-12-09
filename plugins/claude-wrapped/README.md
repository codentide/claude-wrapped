# wrapped (steps 1-3: stats.json, the story HTML and the /wrapped:claude-wrapped-2026 skill)

`node bin/wrapped.mjs [--out stats.json] [--json] [--since D] [--until D] [--include-private] [--debug] [--demo] [--no-symlinks] [--root DIR]`

Zero dependencies, Node >= 20. Reads `~/.claude` (read-only) and writes aggregate stats.

## The story (step 2)

`--html [FILE]` renders `template/index.html` with the stats and the template copy (`lib/copy.mjs`, `--no-ai` mode) into one self-contained HTML (default `./claude-wrapped-<year>.html`; stats.json is only written with `--out`). `--open` opens it (`open` on macOS, `xdg-open` elsewhere). The page reads one inline JSON script (`wrapped-data`): the stats plus a `copy` object with every data-dependent line, keyed per slide. Slides with missing or zero data are skipped; the battle and embarrassing-moment slides only exist with `--include-private`. Everything from the data is escaped before it reaches the DOM.

## How tools are counted

`tools.top` counts `tool_use` blocks from main sessions only, deduped by tool_use id, with every `mcp__*` tool grouped as "MCP"; sub-agent calls are excluded (`tools.totalAllAgents` has them) and `bashShare` is Bash / main-session total.

## How El Patrón is decided

Patrón measures deliberate delegation, not sub-agent volume, because Claude, skills and plugins spawn sub-agents on their own. Launches of Claude Code's built-in types (`Explore`, `general-purpose`, `Plan`, ...; list in `lib/builtins.mjs`) and plugin agents (`plugin:agent`, launched by the plugin's own skills) are counted as `agentsAuto` and do not count. What counts as `deliberate` is `agentsCustom` (launches of agents you defined yourself, with no namespace; their names are never printed), plus `workflowRuns` (the `Workflow` tool, which you opt into), plus `delegationPrompts` (your own prompts that ask for it: "subagentes", "en paralelo", "delega", "fan out", "use N agents"...; prompts over 1500 characters are ignored). Only launches from your own session are counted, not the ones a sub-agent makes. Patrón needs at least 20 deliberate actions and either 1.5 per active day or delegation prompts in 3% of your prompts. `node bin/wrapped.mjs --calibrate` prints the archetype share table (one "person" per session with 15+ prompts, numbers only) to check the thresholds.

## Privacy

- Default output holds numbers and words only: no prompt text, paths, repo/branch names, ticket ids, emails or uuids. `--include-private` adds a top-level `private` key; never share it.
- `commands.top` / `skills.top` list only names in the hardcoded allowlist `lib/builtins.mjs` (built-in Claude Code slash commands and Anthropic-shipped skills). Everything else (custom skills, plugin skills like `x:y`, user commands) appears publicly only as `custom: { invocations, distinct }`; the names live in `private.commands` / `private.skills`.

## Claude-written copy (step 3)

`--copy FILE` merges a JSON file over the template copy, per key (implies `--html`). Each value must be a plain string, trimmed, within its max length (`lib/copy.mjs`, `COPY_FIELDS`), with no HTML, markdown or line breaks. Anything invalid or missing keeps the template line and prints one `Warning: copy: <key> <reason>` on stderr; unknown keys are ignored; `battle.*` and `weird.*` are merged only with `--include-private`. `--copy-schema` prints every key with its limit and intent.

The skill `skills/claude-wrapped-2026/SKILL.md` (invoked as `/wrapped:claude-wrapped-2026`) drives it: stats to a temp dir, Claude reads only `stats.json` and writes `copy.json`, the CLI renders with `--copy --open`. Try it without installing: `claude --plugin-dir plugins/claude-wrapped`, or add the marketplace: `/plugin marketplace add <path to this repo>` then `/plugin install wrapped@codentide`. (The plugin is named `wrapped` because names starting with `claude-` are reserved.)
