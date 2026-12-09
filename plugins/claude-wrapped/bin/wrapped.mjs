#!/usr/bin/env node
// Claude Wrapped CLI: reads local Claude Code logs and writes stats.json (aggregates only).
import { spawn } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { classify } from '../lib/archetypes.mjs';
import { copySchemaText, mergeCopy, templateCopy } from '../lib/copy.mjs';
import { demoStats } from '../lib/demo.mjs';
import { DebugLog } from '../lib/parse.mjs';
import { outputName, renderHtml } from '../lib/render.mjs';
import { buildStats, calibrationPersons, readCleanupDays, CLEANUP_DEFAULT_DAYS } from '../lib/stats.mjs';

const USAGE = `Usage: node wrapped.mjs [--out stats.json] [--json] [--since YYYY-MM-DD] [--until YYYY-MM-DD]
                  [--include-private] [--debug] [--demo] [--root DIR] [--stats FILE] [--calibrate]

  --out FILE          where to write the stats (default: ./stats.json)
  --json              print to stdout instead of writing a file
  --since / --until   inclusive local-date window
  --include-private   add a top-level "private" key (session label, embarrassing prompts). Never share it.
  --debug             log unrecognized record types/fields and bad lines to stderr
  --demo              synthetic data, does not read ~/.claude
  --no-symlinks       do not follow symlinked project dirs (default: follow)
  --root DIR          read another .claude directory (default: ~/.claude)
  --stats FILE        render from a stats.json written earlier instead of reading the logs again,
                      so the HTML shows exactly the numbers the copy was written from
  --html [FILE]       write the story as one self-contained HTML (default: ./claude-wrapped-<year>.html);
                      the stats.json is only written if you also pass --out
  --open              open the HTML in the browser (implies --html)
  --no-ai             use the built-in template copy (the default)
  --copy FILE         merge Claude-written copy (JSON) over the template copy, per key; invalid or missing
                      keys fall back to the template line with a warning on stderr (implies --html)
  --calibrate         debug: print the archetype share table, one "person" per main session with >= 15 prompts, then exit
  --copy-schema       print the copy keys, their max length and intent, then exit`;

const DATE = /^\d{4}-\d{2}-\d{2}$/;

// Opens a file with the OS default handler: `open` on macOS, `xdg-open` elsewhere.
function openFile(file) {
  const child = spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [file], { stdio: 'ignore', detached: true });
  child.on('error', (err) => process.stderr.write(`Could not open the browser (${err.message}); open ${file} by hand.\n`));
  child.unref();
}

// Reads Claude's copy file; an unreadable or malformed file is one warning and the whole template copy.
async function loadCopy(file, stats, includePrivate) {
  let raw;
  try {
    raw = JSON.parse(await readFile(resolve(file), 'utf8'));
  } catch (err) {
    return { copy: templateCopy(stats), warnings: [`copy: could not read ${file} (${err.message}), using the template copy`] };
  }
  return mergeCopy(templateCopy(stats), raw, stats, { includePrivate });
}

async function main() {
  // `--html` takes an optional file: a bare flag means the default name.
  const argv = process.argv.slice(2).map((a, i, all) => (a === '--html' && (i === all.length - 1 || all[i + 1].startsWith('--')) ? '--html=' : a));
  let values;
  try {
    ({ values } = parseArgs({
      args: argv,
      options: {
        out: { type: 'string' }, json: { type: 'boolean' }, since: { type: 'string' }, until: { type: 'string' },
        'include-private': { type: 'boolean' }, debug: { type: 'boolean' }, 'no-symlinks': { type: 'boolean' }, demo: { type: 'boolean' }, root: { type: 'string' }, stats: { type: 'string' }, html: { type: 'string' }, open: { type: 'boolean' }, 'no-ai': { type: 'boolean' }, copy: { type: 'string' }, 'copy-schema': { type: 'boolean' }, calibrate: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
      },
    }));
  } catch (err) {
    process.stderr.write(`${err.message}\n${USAGE}\n`);
    return 2;
  }
  if (values.help) { process.stdout.write(USAGE + '\n'); return 0; }
  if (values['copy-schema']) { process.stdout.write(copySchemaText()); return 0; }
  if (values.copy && values['no-ai']) { process.stderr.write(`--copy and --no-ai are mutually exclusive\n${USAGE}\n`); return 2; }
  for (const k of ['since', 'until']) {
    if (values[k] && !DATE.test(values[k])) { process.stderr.write(`--${k} must be YYYY-MM-DD\n${USAGE}\n`); return 2; }
  }

  if (values.calibrate) {
    const root = resolve(values.root || join(homedir(), '.claude'));
    const persons = await calibrationPersons({ root, since: values.since, until: values.until, followSymlinks: !values['no-symlinks'] });
    const share = {};
    for (const p of persons) { const r = classify(p, 15); share[r.main.id] = (share[r.main.id] || 0) + 1; }
    process.stdout.write(`${persons.length} sessions with >= 15 prompts\n`);
    for (const [id, n] of Object.entries(share).sort((a, b) => b[1] - a[1])) process.stdout.write(`${id.padEnd(12)} ${n}\t${Math.round((n / persons.length) * 100)}%\n`);
    return 0;
  }

  const includePrivate = Boolean(values['include-private']);
  let stats;
  if (values.stats) {
    if (values.demo || values.since || values.until || values.root) {
      process.stderr.write(`--stats cannot be combined with --demo, --since, --until or --root\n${USAGE}\n`);
      return 2;
    }
    try {
      stats = JSON.parse(await readFile(resolve(values.stats), 'utf8'));
    } catch (err) {
      process.stderr.write(`could not read --stats ${values.stats}: ${err.message}\n`);
      return 1;
    }
    // Private data is only kept when the flag is passed again at render time.
    if (!includePrivate) delete stats.private;
  } else if (values.demo) {
    stats = demoStats({ includePrivate });
  } else {
    const root = resolve(values.root || join(homedir(), '.claude'));
    const cleanup = await readCleanupDays(root);
    const partial = cleanup !== null && cleanup <= 60;
    if (partial) {
      process.stderr.write(`Warning: cleanupPeriodDays is ${cleanup}${cleanup === CLEANUP_DEFAULT_DAYS ? ' (or unset, which means 30)' : ''} in ${join(root, 'settings.json')}. Claude Code deletes older logs, so these stats cover only what is left. (Nothing was changed.)\n`);
    }
    const debug = values.debug ? new DebugLog() : null;
    stats = await buildStats({ root, since: values.since, until: values.until, includePrivate, debug, followSymlinks: !values['no-symlinks'], meta: { cleanupPeriodDays: cleanup, partialHistory: partial } });
    debug?.report();
  }

  const wantHtml = values.html !== undefined || values.open || Boolean(values.copy);
  if (wantHtml) {
    const out = resolve(values.html || outputName(stats));
    let copy;
    if (values.copy) {
      const merged = await loadCopy(values.copy, stats, includePrivate);
      copy = merged.copy;
      for (const w of merged.warnings) process.stderr.write(`Warning: ${w}\n`);
    }
    await writeFile(out, await renderHtml(stats, { includePrivate, copy }));
    process.stderr.write(`Wrote ${out}${includePrivate ? ' (includes PRIVATE slides: do not share)' : ''}\n`);
    if (values.open) openFile(out);
  }
  const body = JSON.stringify(stats, null, 2) + '\n';
  if (values.json) process.stdout.write(body);
  else if (!wantHtml || values.out) {
    const out = resolve(values.out || 'stats.json');
    await writeFile(out, body);
    process.stderr.write(`Wrote ${out}${includePrivate ? ' (includes PRIVATE section: do not share)' : ''}\n`);
  }
  return 0;
}

main().then((code) => { process.exitCode = code; }, (err) => { process.stderr.write(`wrapped: ${err.stack || err}\n`); process.exitCode = 1; });
