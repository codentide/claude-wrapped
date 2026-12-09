---
name: claude-wrapped-2026
description: Build the user's "Claude Wrapped", a Spotify-Wrapped-style story of their Claude Code usage, with Spanish copy written by Claude from aggregate stats only, then open it as a local HTML file. Use when the user types /wrapped:claude-wrapped-2026 or asks for their Claude Code year in review or recap.
argument-hint: "[--year YYYY | --since YYYY-MM-DD --until YYYY-MM-DD] [--include-private | --no-private]"
disable-model-invocation: true
allowed-tools: Bash(node *), Bash(mktemp *), Read, Write
---

# /wrapped:claude-wrapped-2026

The CLI lives at `${CLAUDE_PLUGIN_ROOT}/bin/wrapped.mjs` (Node 20+, no dependencies). It reads `~/.claude` read-only.
You write only one file, `copy.json`, and you read only `stats.json` (never transcripts, `~/.claude`, or any other file).

Arguments the user typed: $ARGUMENTS

## Flags to pass through

- `--year YYYY` means `--since YYYY-01-01 --until YYYY-12-31`. `--since` and `--until` (`YYYY-MM-DD`) pass as they are. With none, the CLI covers everything it finds.
- **Private slides are on by default, but always confirmed.** `--include-private` adds two slides: "Tu batalla del año" (one task name) and "Tu momento más bochornoso" (one of the user's own prompts). It is the only way private text can appear. Before step 2, ask once in Spanish (with the AskUserQuestion tool if available), the include option first and marked as recommended, and this text in the question: "Esto muestra en el HTML (solo en tu máquina) el nombre de una tarea y uno de tus mensajes. ¿Lo incluyo?". Wait for the answer. Skip the question only when `$ARGUMENTS` already decides it: `--include-private` means include, `--no-private` means exclude. The share card never carries private text either way.

## Steps

1. **Temp dir.** `WORK=$(mktemp -d)`. Every file below goes there.
2. **Stats.** Run `node "${CLAUDE_PLUGIN_ROOT}/bin/wrapped.mjs" --out "$WORK/stats.json" [--since ... --until ...] [--include-private if the user said yes]`. Keep stderr: a `Warning:` about `cleanupPeriodDays` means the history is partial, so say so at the end.
3. **Schema.** Run `node "${CLAUDE_PLUGIN_ROOT}/bin/wrapped.mjs" --copy-schema`. It lists every key, its max length and its intent. Those limits are what fits the layout.
4. **Read** `$WORK/stats.json` and nothing else. Skim `references/tone.md` once for the voice.
5. **Write** `$WORK/copy.json`: one JSON object keyed by slide, e.g. `{"time": {"sub": "..."}, "archetype": {"voice": "...", "punch": "..."}}`. Write only the keys the schema lists; skip the `battle.*` and `weird.*` keys unless `--include-private` is on.
   With private slides on, choose `weird.pick` first (see "Picking the embarrassing message" below), then write `weird.sticker` and `weird.sub` about that message.
6. **Render.** Run `node "${CLAUDE_PLUGIN_ROOT}/bin/wrapped.mjs" --stats "$WORK/stats.json" [--include-private if used in step 2] --copy "$WORK/copy.json" --html "$WORK/claude-wrapped.html" --open`. `--stats` renders from the same file you read, so the numbers on screen match your copy (do not pass window flags here). Every `Warning: copy: ...` line on stderr is one key that fell back to the template line: fix those keys (too long, HTML or markdown, wrong type) and render once more. Do not loop more than twice.
7. **Tell the user** in Spanish: the HTML path (`$WORK/claude-wrapped.html`), that it is a single local file, which window it covers (`period.first` to `period.last`; hours reach back to `hours.coversFrom`, estimated from `history.jsonl` where transcripts were deleted), and any leftover warning. If private slides are on, add that the file contains a task name and a prompt, so it is not for sharing.

## Rules for the copy

- **Language and voice:** Spanish, neutral "tú" (never voseo: no "sos", "mandás", "tenés"). Cheeky reverse psychology: the number sets the fact, the line flips it with complicity, short and never humiliating. `card.brag` is first person ("yo"); every other line is second person.
- **One sly closing line per slide** (`punch` or `sub`), like "Spoiler: casi nunca estaba listo." The prefix "Spoiler:" is a signature: use it once in the whole file, at most twice.
- **Every claim is backed by a number in `stats.json`.** Quote the number or something derived from it by plain arithmetic (hours to days). Never invent a fact, a habit, a time of day, a project or a tool the stats do not show. If you cannot back a joke with a field, use a different joke or leave the key out and the template line stays.
- **Picking the message (`weird.pick`).** `private.embarrassing` is a shortlist of up to 30 of the user's prompts; ignore its score. The slide shows "Un día le escribiste esto a Claude:" and one message, with no context. Pick by the screenshot test: a friend sees only that message. Would they laugh, or would the user blush? The joke comes from the missing context, not from the message being wrong.
  - What wins: (1) talking to Claude as a person: pleading, scolding, reconciling, betrayal ("lo habíamos hablado"); (2) drama out of proportion: "por dios", caps or "nooooo" over something small; (3) lines that sound like something else without context (accidental double meaning, life outside the screen); (4) small confessions: admitting you forgot, did not understand, or broke something; (5) odd requests: asking Claude for something nobody asks a coding tool, or something oddly specific or personal, that reads absurd on its own.
  - What loses, even with caps or typos: plain instructions, status updates, tech questions without emotion, anything that needs the code to be funny, insults that are only mean, anything naming a person, company or client, and anything that would really embarrass someone at work.
  - How: shortlist 3, read each one after "Un día le escribiste esto a Claude:" and keep the one with the biggest laugh. Ties go to the shorter one and to the one addressed to Claude. Write the index as a string, e.g. `"weird": {"pick": "12", ...}`.
  - Then `weird.sticker` and `weird.sub` play on the missing context ("Claude todavía no sabe qué habían hablado"), never on explaining it.
- **Private text:** without a `private` key in `stats.json`, no quoting and no paraphrasing of anything that looks like a user's text, task name, repo, ticket or person. With it, you may refer to it only in `battle.*` and `weird.*`, and never repeat the prompt word for word.
- **Tease habits, never quality.** Jokes are about how the user works (hours, streaks, rm -rf, "dale", swears), not about whether their work, code or questions are good or bad.
- **Plain text only.** No HTML, no markdown, no emoji, no line breaks; straight text with «» for quotes. Do not exceed the max length of a key: a line that is too long is discarded, not cut.
- Vary the jokes across slides; do not repeat the same structure or word twice.

Good and bad lines, per case: [references/tone.md](references/tone.md).
