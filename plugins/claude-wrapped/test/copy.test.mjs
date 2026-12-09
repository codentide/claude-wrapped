// Claude-written copy: merge, validation fallbacks, --copy and --copy-schema. Run with: node --test
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { COPY_FIELDS, COPY_LIMITS, mergeCopy, templateCopy } from '../lib/copy.mjs';
import { demoStats } from '../lib/demo.mjs';

const run = promisify(execFile);
const CLI = join(dirname(fileURLToPath(import.meta.url)), '..', 'bin', 'wrapped.mjs');
const stats = demoStats({ includePrivate: true });
const tpl = () => templateCopy(stats);
const dataOf = (html) => JSON.parse(/<script id="wrapped-data" type="application\/json">([\s\S]*?)<\/script>/.exec(html)[1]);

test('merge: valid keys override the template per key, trimmed; the rest stays', () => {
  const { copy, warnings } = mergeCopy(tpl(), { time: { sub: '  Son 14 días sin parpadear.  ' }, card: { brag: 'Dije «dale» 212 veces.' } }, stats);
  assert.equal(copy.time.sub, 'Son 14 días sin parpadear.');
  assert.equal(copy.card.brag, 'Dije «dale» 212 veces.');
  assert.equal(copy.time.punch, tpl().time.punch); // untouched sibling key
  assert.deepEqual(copy.traits, tpl().traits); // traits are never overridable
  assert.ok(warnings.every((w) => /missing/.test(w))); // only the keys Claude did not write
});

test('fallback: too long', () => {
  const { copy, warnings } = mergeCopy(tpl(), { time: { sticker: 'x'.repeat(COPY_LIMITS['time.sticker'] + 1) } }, stats);
  assert.equal(copy.time.sticker, tpl().time.sticker);
  assert.equal(warnings.filter((w) => w.startsWith('copy: time.sticker too long')).length, 1);
});

test('fallback: wrong type', () => {
  for (const bad of [42, null, ['a'], { a: 1 }, true]) {
    const { copy, warnings } = mergeCopy(tpl(), { time: { sub: bad } }, stats);
    assert.equal(copy.time.sub, tpl().time.sub);
    assert.equal(warnings.filter((w) => w.startsWith('copy: time.sub wrong type')).length, 1, JSON.stringify(bad));
  }
});

test('fallback: HTML-looking, markdown-looking, empty and multi-line strings', () => {
  const cases = { '<b>hola</b>': 'HTML', 'a <img src=x onerror=alert(1)>': 'HTML', 'caf&eacute;': 'HTML', '**negrita**': 'markdown', 'usa `rm -rf`': 'markdown', '# Título': 'markdown', '[a](http://x)': 'markdown', '   ': 'empty', 'a\nb': 'control' };
  for (const [bad, why] of Object.entries(cases)) {
    const { copy, warnings } = mergeCopy(tpl(), { time: { sub: bad } }, stats);
    assert.equal(copy.time.sub, tpl().time.sub, bad);
    assert.ok(warnings.some((w) => w.startsWith('copy: time.sub') && w.includes(why === 'control' ? 'control' : why === 'empty' ? 'empty' : `looks like ${why}`)), bad);
  }
  // Ordinary punctuation, guillemets, rm -rf and a plain "<" in prose are fine.
  const ok = 'Hiciste rm -rf 14 veces: «alguna carpeta» se despidió (1 < 2).';
  assert.equal(mergeCopy(tpl(), { time: { sub: ok } }, stats).copy.time.sub, ok);
});

test('fallback: missing key warns once, only for slides that are shown; unknown keys are ignored', () => {
  const { copy, warnings } = mergeCopy(tpl(), { time: { sub: 'ok' }, nope: { x: 'y' }, time2: 'z' }, stats);
  assert.equal(copy.nope, undefined);
  assert.equal(warnings.filter((w) => w.includes('time.punch missing')).length, 1);
  assert.ok(!warnings.some((w) => /nope|time2/.test(w)));
  // A slide that is not shown (no word of the year) does not warn about its keys.
  const noWord = { ...stats, word: null };
  assert.ok(!mergeCopy(templateCopy(noWord), {}, noWord).warnings.some((w) => w.includes('word.')));
});

test('private slides: their keys are merged only with includePrivate', () => {
  const raw = { battle: { sticker: 'brutal', sub: 'Fue larga.' } };
  const off = mergeCopy(tpl(), raw, stats);
  assert.equal(off.copy.battle.sticker, tpl().battle.sticker);
  assert.ok(!off.warnings.some((w) => w.includes('battle.')));
  const on = mergeCopy(tpl(), raw, stats, { includePrivate: true });
  assert.equal(on.copy.battle.sticker, 'brutal');
});

test('a non-object file is one warning and the full template copy', () => {
  for (const raw of [null, [], 'text', 7]) {
    const { copy, warnings } = mergeCopy(tpl(), raw, stats);
    assert.deepEqual(copy, tpl());
    assert.equal(warnings.length, 1);
  }
});

test('--copy-schema prints every key with its limit and intent, without reading any data', async () => {
  const { stdout } = await run('node', [CLI, '--copy-schema', '--root', '/nonexistent']);
  for (const f of COPY_FIELDS) {
    const line = stdout.split('\n').find((l) => l.startsWith(f.key + ' '));
    assert.ok(line, f.key);
    assert.match(line, new RegExp(`\\s${f.max}\\s`));
    assert.ok(line.includes(f.intent));
  }
  assert.match(stdout, /only with --include-private/);
});

test('CLI --copy: valid lines render escaped, invalid ones fall back with one warning each on stderr', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'wrapped-copy-'));
  const copyFile = join(dir, 'copy.json'), out = join(dir, 'a.html');
  await writeFile(copyFile, JSON.stringify({
    time: { sub: 'Son 14 días «sin parpadear».', punch: 'y'.repeat(500), sticker: 12 },
    streak: { sub: '<script>alert(1)</script>' },
    archetype: { voice: 'Voz de Claude con rm -rf & más.' },
  }));
  const { stderr } = await run('node', [CLI, '--demo', '--copy', copyFile, '--html', out]);
  const data = dataOf(await readFile(out, 'utf8'));
  assert.equal(data.copy.time.sub, 'Son 14 días «sin parpadear».');
  assert.equal(data.copy.archetype.voice, 'Voz de Claude con rm -rf & más.');
  assert.equal(data.copy.time.punch, tpl().time.punch);
  assert.equal(data.copy.streak.sub, templateCopy(demoStats()).streak.sub);
  for (const k of ['time.punch too long', 'time.sticker wrong type', 'streak.sub looks like HTML']) {
    assert.equal(stderr.split('\n').filter((l) => l.startsWith('Warning: copy: ' + k)).length, 1, k);
  }
  assert.ok(!(await readFile(out, 'utf8')).includes('<script>alert(1)')); // fell back; nothing raw reaches the page
});

test('CLI --copy with a missing or broken file: one warning, template copy, exit 0; --no-ai conflicts', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'wrapped-copy-'));
  const out = join(dir, 'a.html'), broken = join(dir, 'broken.json');
  await writeFile(broken, '{not json');
  for (const file of [join(dir, 'nope.json'), broken]) {
    const { stderr } = await run('node', [CLI, '--demo', '--copy', file, '--html', out]);
    assert.equal(stderr.split('\n').filter((l) => l.startsWith('Warning: copy: could not read')).length, 1);
    assert.deepEqual(dataOf(await readFile(out, 'utf8')).copy, templateCopy(demoStats()));
  }
  await assert.rejects(run('node', [CLI, '--demo', '--copy', broken, '--no-ai', '--html', out]), (e) => e.code === 2);
});

test('weird.pick: valid index moves that candidate first, invalid one warns and is ignored', async () => {
  const { mergeCopy, templateCopy } = await import('../lib/copy.mjs');
  const { renderHtml } = await import('../lib/render.mjs');
  const stats = { private: { embarrassing: [{ score: 9, text: 'boring one' }, { score: 2, text: 'the funny one' }] } };
  const ok = mergeCopy(templateCopy(stats), { weird: { pick: '1' } }, stats, { includePrivate: true });
  assert.equal(ok.copy.weird.pick, '1');
  const html = await renderHtml(stats, { includePrivate: true, copy: ok.copy });
  const data = JSON.parse(/<script id="wrapped-data" type="application\/json">(.*?)<\/script>/s.exec(html)[1]);
  assert.equal(data.private.embarrassing[0].text, 'the funny one');
  assert.equal(stats.private.embarrassing[0].text, 'boring one', 'stats are not mutated');
  for (const bad of ['5', 'x', 1]) {
    const r = mergeCopy(templateCopy(stats), { weird: { pick: bad } }, stats, { includePrivate: true });
    assert.equal(r.copy.weird.pick, undefined);
    assert.ok(r.warnings.some((w) => w.startsWith('copy: weird.pick')));
  }
});

test('embarrassing shortlist: a line addressed to Claude outranks a plain instruction with the same signals', async () => {
  const { pickEmbarrassing } = await import('../lib/lang.mjs');
  const picked = pickEmbarrassing(['cambia el color del boton ya!!', 'claude, que hiciste con el boton!!']);
  assert.equal(picked[0].text, 'claude, que hiciste con el boton!!');
  assert.ok(picked[0].score > picked[1].score);
});

test('language: attachment and paste placeholders are not words', async () => {
  const { stripPlaceholders } = await import('../lib/lang.mjs');
  assert.equal(stripPlaceholders('[Image #1] mira esto'), 'mira esto');
  assert.equal(stripPlaceholders('[Pasted text #2 +40 lines] arregla'), 'arregla');
  assert.equal(stripPlaceholders('[Image #3]'), '');
});
