// Render step: stats.json -> self-contained HTML. Run with: node --test
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { chmod, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { ARCHETYPE_IDS, templateCopy } from '../lib/copy.mjs';
import { demoStats } from '../lib/demo.mjs';
import { outputName, renderHtml, safeJson } from '../lib/render.mjs';

const run = promisify(execFile);
const here = dirname(fileURLToPath(import.meta.url));
const CLI = join(here, '..', 'bin', 'wrapped.mjs');
const TEMPLATE = join(here, '..', 'template', 'index.html');

// The JSON the page will read, extracted the way the browser does (textContent of the data script).
const dataOf = (html) => {
  const m = /<script id="wrapped-data" type="application\/json">([\s\S]*?)<\/script>/.exec(html);
  assert.ok(m, 'data script present');
  return JSON.parse(m[1]);
};

test('render injects valid JSON with the stats and the template copy', async () => {
  const stats = demoStats();
  const html = await renderHtml(stats);
  const data = dataOf(html);
  assert.equal(data.period.first, stats.period.first);
  assert.equal(data.volume.prompts, stats.volume.prompts);
  assert.equal(data.archetype.main.id, 'castor');
  assert.ok(data.copy.time.sub && data.copy.archetype.voice && data.copy.card.brag);
  assert.ok(!html.includes('__WRAPPED_DATA__'));
  assert.match(html, /default-src 'none'/); // CSP untouched
});

test('no private content in the HTML without the flag, present with it', async () => {
  const stats = demoStats({ includePrivate: true });
  const text = stats.private.embarrassing[0].text, label = stats.private.battle.label;
  const off = await renderHtml(stats); // includePrivate defaults to false: the section is dropped even if stats carries it
  assert.ok(!off.includes(text) && !off.includes(label) && !off.includes('DEMO-101'));
  assert.equal(dataOf(off).private, undefined);
  const on = await renderHtml(stats, { includePrivate: true });
  assert.equal(dataOf(on).private.battle.label, label);
});

test('CLI --html: private slides only with --include-private; default file name; --open runs the OS opener', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'wrapped-'));
  const out = join(dir, 'a.html');
  await run('node', [CLI, '--demo', '--html', out]);
  const plain = await readFile(out, 'utf8');
  assert.ok(!plain.includes('DEMO-101') && !plain.includes('Checkout redesign'));
  await run('node', [CLI, '--demo', '--include-private', '--html', out]);
  assert.ok((await readFile(out, 'utf8')).includes('DEMO-101'));

  // Bare --html writes ./claude-wrapped-<year>.html in the cwd.
  await run('node', [CLI, '--demo', '--html'], { cwd: dir });
  assert.ok((await readFile(join(dir, outputName(demoStats())), 'utf8')).includes('wrapped-data'));
  assert.equal(outputName(demoStats()), 'claude-wrapped-2026.html');

  // --open: fake `open` / `xdg-open` on PATH record the argument they get.
  const bin = join(dir, 'bin'), log = join(dir, 'opened.log');
  await run('mkdir', [bin]);
  for (const name of ['open', 'xdg-open']) {
    await writeFile(join(bin, name), `#!/bin/sh\necho "$@" >> "${log}"\n`);
    await chmod(join(bin, name), 0o755);
  }
  await run('node', [CLI, '--demo', '--html', out, '--open'], { env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
  // The opener is spawned detached, so poll for its log instead of assuming a fixed delay.
  let logged = '';
  for (let i = 0; i < 40 && !logged; i++) {
    await new Promise((r) => setTimeout(r, 100));
    logged = await readFile(log, 'utf8').catch(() => '');
  }
  assert.equal(logged.trim(), out);
});

test('text from the data cannot become markup', async () => {
  const evil = '<img src=x onerror=alert(1)>';
  const stats = demoStats({ includePrivate: true });
  stats.word.word = evil;
  stats.private.embarrassing[0].text = '</script><script>alert(1)</script>';
  const html = await renderHtml(stats, { includePrivate: true });
  // Inside the page's JSON no "<" survives, and the string round-trips intact.
  const raw = /<script id="wrapped-data" type="application\/json">([\s\S]*?)<\/script>/.exec(html)[1];
  assert.ok(!raw.includes('<'));
  assert.equal(JSON.parse(raw).word.word, evil);
  assert.equal(JSON.parse(raw).private.embarrassing[0].text, '</script><script>alert(1)</script>');
  assert.ok(!safeJson({ a: ' ' }).includes(' '));
  // The template escapes every data string with esc() before it reaches innerHTML.
  const tpl = await readFile(TEMPLATE, 'utf8');
  const esc = new Function(`${/const esc=(v=>[^\n]*);\n/.exec(tpl)[1].replace(/^v=>/, 'const f=v=>')}; return f;`.replace('const f=v=>', 'return v=>'))();
  assert.equal(esc(evil), '&lt;img src=x onerror=alert(1)&gt;');
  assert.equal(esc(`"'&`), '&quot;&#39;&amp;');
});

test('template copy exists for every archetype and never leaks undefined/NaN', () => {
  assert.equal(ARCHETYPE_IDS.length, 16);
  for (const id of ARCHETYPE_IDS) {
    const stats = demoStats();
    stats.archetype.main = { id, name: id, nameFeminine: id };
    const copy = templateCopy(stats);
    const text = JSON.stringify(copy);
    assert.ok(copy.archetype.voice.length > 10 && copy.archetype.punch.length > 5 && copy.card.brag.length > 10, id);
    assert.ok(!/undefined|NaN|null/.test(text), `${id}: ${text.match(/.{0,30}(undefined|NaN|null).{0,30}/)}`);
  }
});

test('copy follows value bands', () => {
  const streak = (days) => { const s = demoStats(); s.streak.longest.days = days; return templateCopy(s).streak; };
  assert.equal(streak(2).sticker, 'ni una racha');
  assert.equal(streak(25).sticker, 'cero días libres');
  assert.match(streak(25).sub, /día 26/);
  const hours = (h) => { const s = demoStats(); s.hours.total = h; return templateCopy(s).time; };
  assert.match(hours(5).sub, /Menos de medio día/);
  assert.match(hours(345).sub, /14 días y medio/);
  assert.match(hours(123456).sub, /5\.144 días/);
});

test('--stats renders from a saved stats.json and drops private data without the flag', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'wrapped-stats-'));
  const statsFile = join(dir, 'stats.json');
  const saved = demoStats({ includePrivate: true });
  saved.hours.total = 4242.4; // a value the demo generator would never produce
  await writeFile(statsFile, JSON.stringify(saved));
  const out = join(dir, 'w.html');
  await run('node', [CLI, '--stats', statsFile, '--html', out]);
  const html = await readFile(out, 'utf8');
  assert.match(html, /4242\.4/);
  assert.doesNotMatch(html, /"private"\s*:/);
  const outPriv = join(dir, 'p.html');
  await run('node', [CLI, '--stats', statsFile, '--include-private', '--html', outPriv]);
  assert.match(await readFile(outPriv, 'utf8'), /"private"\s*:/);
  await assert.rejects(run('node', [CLI, '--stats', statsFile, '--until', '2026-01-01', '--html', out]), (e) => e.code === 2);
});
