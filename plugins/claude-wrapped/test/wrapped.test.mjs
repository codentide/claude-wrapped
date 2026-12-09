// Run with: node --test   (from plugins/claude-wrapped)
process.env.TZ = 'UTC'; // fixtures use fixed UTC timestamps; keep the local day stable
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtemp, readFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { classify, longestStreak } from '../lib/archetypes.mjs';
import { censor, fold, swearMatches } from '../lib/lang.mjs';
import { DebugLog } from '../lib/parse.mjs';
import { bashKind, buildStats } from '../lib/stats.mjs';

const run = promisify(execFile);
const here = dirname(fileURLToPath(import.meta.url));
const ROOT = join(here, 'fixtures', 'claude');
const CLI = join(here, '..', 'bin', 'wrapped.mjs');

test('dedupes assistant usage by message.id and counts subagent files', async () => {
  const debug = new DebugLog();
  const s = await buildStats({ root: ROOT, debug });
  // msg_A appears twice in main and once in a sub-agent file; B, C, D, E are unique -> 5 messages.
  assert.equal(s.tokens.uniqueMessages, 5);
  // Per message: input 10 + cache read 1000 + cache creation 100, plus the largest output seen (A: 100).
  assert.equal(s.tokens.total, 5 * 1110 + 100 + 50 + 20 + 30 + 5);
  assert.equal(s.tokens.output, 205);
  // Two agent-*.jsonl files (direct + workflow); journal.jsonl is not an agent.
  assert.equal(s.subagents.count, 2);
  assert.deepEqual(s.models.byMessages.map((m) => [m.family, m.messages]), [['Opus', 2], ['Haiku', 2], ['Sonnet', 1]]);
  // Cost comes from the last cost-state.
  assert.equal(s.cost.totalUSD, 1.5);
  assert.equal(s.tokens.crossCheck.sessionsCompared, 1);
  assert.equal(s.tokens.crossCheck.costStateTotal, 3 * 1110 + 170);
});

test('skips malformed lines and api-request/queue-operation records without crashing', async () => {
  const debug = new DebugLog();
  const s = await buildStats({ root: ROOT, debug });
  assert.equal(debug.badLines, 1);
  assert.equal(debug.skipped, 2);
  assert.equal(s.volume.prompts, 6); // meta, tool results and slash commands are not prompts
  assert.equal(s.volume.slashCommands, 1);
  assert.deepEqual(s.commands.top, [{ name: 'clear', count: 1 }]);
  assert.deepEqual(s.skills.top, []); // 'commit' is not on the allowlist, so it is aggregate-only
  assert.deepEqual(s.skills.custom, { invocations: 1, distinct: 1 });
});

test('tools, rm -rf and Bash share come from main sessions', async () => {
  const s = await buildStats({ root: ROOT });
  assert.equal(s.tools.total, 4); // Bash, Read, mcp, Skill (the sub-agent Bash is only in totalAllAgents)
  assert.equal(s.tools.totalAllAgents, 5);
  assert.equal(s.tools.bashShare, 25);
  assert.ok(s.tools.top.some((t) => t.name === 'MCP' && t.count === 1));
  assert.equal(s.rmrf, 1);
  assert.equal(s.volume.commits, 1);
});

test('language stats come from history.jsonl', async () => {
  const s = await buildStats({ root: ROOT });
  assert.equal(s.meta.langSource, 'history');
  assert.equal(s.word.word, 'listo');
  assert.equal(s.word.asOpener, 2);
  assert.equal(s.swears.total, 3);
  assert.equal(s.swears.favorite.word, 'estupido');
  assert.equal(s.swears.favorite.censored, 'estúp*do');
  assert.equal(s.swears.strongest.word, 'malparido');
  assert.equal(s.swears.strongest.censored, 'malp@#%do');
  assert.equal(s.karma.polite, 1);
  assert.equal(s.karma.thanks, 1);
});

test('streak, record day and per-day strip', async () => {
  const s = await buildStats({ root: ROOT });
  assert.deepEqual(s.streak.longest, { days: 5, start: '2026-03-01', end: '2026-03-05' });
  assert.deepEqual(s.streak.record, { date: '2026-03-01', count: 2 });
  assert.deepEqual(s.streak.perDay, { start: '2026-03-01', counts: [2, 1, 1, 1, 1] });
  const w = await buildStats({ root: ROOT, since: '2026-03-02', until: '2026-03-04' });
  assert.equal(w.period.first, '2026-03-02');
  assert.equal(w.volume.prompts, 3);
});

test('longestStreak handles gaps, duplicates and empty input', () => {
  assert.deepEqual(longestStreak([]), { days: 0, start: null, end: null });
  const r = longestStreak(['2026-01-01', '2026-01-02', '2026-01-02', '2026-01-04', '2026-01-05', '2026-01-06', '2026-02-28', '2026-03-01']);
  assert.deepEqual(r, { days: 3, start: '2026-01-04', end: '2026-01-06' });
  assert.equal(longestStreak(['2026-02-28', '2026-03-01']).days, 2); // month boundary, non-leap year
});

test('censor keeps the mock look and never returns the plain word', () => {
  assert.equal(censor('estupido'), 'estúp*do');
  assert.equal(censor('malparido'), 'malp@#%do');
  for (const w of ['mierda', 'puta', 'carajo', 'wtf', 'hijueputa']) {
    const c = censor(w);
    assert.notEqual(c, w);
    assert.match(c, /[*@#%]/);
    assert.ok(c.endsWith(w.slice(-2)) || w.length <= 3);
  }
  assert.deepEqual(swearMatches('Estúpido y estupido, malparido').map((m) => m.word), ['estupido', 'estupido', 'malparido']);
  assert.equal(fold('Estúpido'), 'estupido');
});

test('archetype rules: Patron with Castor + Kamikaze traits, Turista below 50 prompts', () => {
  const p = {
    prompts: 1000, chars: 100000, rubber: 50, why: 40, polite: 10, thanks: 2, swears: 3, slash: 0, interruptions: 20, rmrf: 150, forcePush: 0,
    commits: 600, turnMs: 0, subagents: 1200, agentsAuto: 300, agentsCustom: 700, workflowRuns: 100, delegationPrompts: 40, compactions: 0, toolErrors: 100, sessions: 120, activeDays: 40, hours: 200, night: 0.05, dawn: 0.05,
    weekend: 0.1, fri: 0.2, longestStreak: 10, tools: { Bash: 7000, Read: 1500, Edit: 700, Write: 300, mcp: 500 }, act: { nav: 1500, edit: 700, create: 300, ops: 2000, other: 5000 },
  };
  const r = classify(p);
  assert.equal(r.main.id, 'patron');
  assert.deepEqual(r.traits.map((t) => t.id), ['castor', 'kamikaze']);
  assert.ok(r.traits[0].signals.cpd > 0);
  assert.equal(classify({ ...p, prompts: 10 }).main.id, 'turista');
  assert.equal(bashKind('git status && grep foo bar'), 'ops');
  assert.equal(bashKind('npm test'), 'test');
});

// Privacy: the default output must carry no personal text, paths, ids or emails.
function assertNoPersonalData(json) {
  // The only "@" allowed is the censoring glyph inside swears.*.censored.
  const noCensored = json.replace(/"censored":\s*"[^"]*"/g, '"censored":""');
  for (const [name, re] of [
    ['home path', /\/Users\//],
    ['ticket id', /ABC-/],
    ['at sign', /@/],
    ['uuid', /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i],
    ['email', /[\w.+-]+@[\w-]+\.[\w.]+/],
    ['repo / branch / prompt text', /secret|someone|example\.com|feature\/|NOOOO|por dios/i],
  ]) assert.ok(!re.test(noCensored), `default output leaks: ${name}`);
}

test('privacy: default stats.json has no personal data, --include-private adds it', async () => {
  const dflt = JSON.stringify(await buildStats({ root: ROOT }), null, 2);
  assertNoPersonalData(dflt);
  assert.ok(!('private' in JSON.parse(dflt)));
  const priv = await buildStats({ root: ROOT, includePrivate: true });
  assert.ok(priv.private);
  assert.equal(priv.private.battle.ticket, 'ABC-123');
  assert.ok(priv.private.embarrassing.some((e) => /NOOOO/.test(e.text)));
});

test('CLI: --json, --include-private, cleanup warning and --demo with an empty HOME', async () => {
  const { stdout, stderr } = await run('node', [CLI, '--root', ROOT, '--json']);
  assertNoPersonalData(stdout);
  assert.match(stderr, /cleanupPeriodDays is 30/);
  const withPriv = JSON.parse((await run('node', [CLI, '--root', ROOT, '--json', '--include-private'])).stdout);
  assert.ok(withPriv.private);

  const home = await mkdtemp(join(tmpdir(), 'wrapped-home-'));
  const demo = await run('node', [CLI, '--demo', '--json'], { env: { ...process.env, HOME: home } });
  const d = JSON.parse(demo.stdout);
  assert.equal(d.demo, true);
  assert.ok(d.hours.total > 0 && d.archetype.main.id);
  assertNoPersonalData(demo.stdout);
  const out = join(home, 'stats.json');
  await run('node', [CLI, '--demo', '--out', out], { env: { ...process.env, HOME: home } });
  assert.equal(JSON.parse(await readFile(out, 'utf8')).schema, 1);
});

test('CLI rejects a bad date', async () => {
  await assert.rejects(run('node', [CLI, '--root', ROOT, '--since', 'yesterday']), /YYYY-MM-DD/);
});

test('custom skill and command names stay out of the default output', async () => {
  const { mkdtemp, mkdir, writeFile, cp } = await import('node:fs/promises');
  const dir = await mkdtemp(join(tmpdir(), 'wrapped-custom-'));
  await cp(ROOT, dir, { recursive: true });
  const f = join(dir, 'projects', '-Users-someone-other', '22222222-2222-4222-8222-222222222222.jsonl');
  const rec = (o) => JSON.stringify(o) + '\n';
  const tu = (id, skill) => rec({ type: 'assistant', timestamp: '2026-03-04T09:05:00Z', message: { id: 'm' + id, model: 'claude-opus-5-5', content: [{ type: 'tool_use', id, name: 'Skill', input: { skill } }], usage: {} } });
  const cmd = rec({ type: 'user', timestamp: '2026-03-04T09:06:00Z', message: { role: 'user', content: '<command-name>/acme-deploy</command-name>' } });
  const { appendFile } = await import('node:fs/promises');
  await appendFile(f, tu('a1', 'acme-review:deep') + tu('a2', 'acme-review:deep') + tu('a3', 'simplify') + cmd);
  const s = await buildStats({ root: dir, includePrivate: true });
  const dflt = JSON.stringify(await buildStats({ root: dir }));
  assert.ok(!/acme/i.test(dflt), 'custom names leaked into default output');
  assert.deepEqual(JSON.parse(dflt).skills.custom, { invocations: 3, distinct: 2 });
  assert.deepEqual(JSON.parse(dflt).commands.custom, { invocations: 1, distinct: 1 });
  assert.ok(JSON.parse(dflt).skills.top.some((t) => t.name === 'simplify'));
  assert.deepEqual(s.private.skills, [{ name: 'acme-review:deep', count: 2 }, { name: 'commit', count: 1 }]);
  assert.deepEqual(s.private.commands, [{ name: 'acme-deploy', count: 1 }]);
});

test('hours: sessions that only survive in history.jsonl are estimated and calibrated', async () => {
  const { historyHours } = await import('../lib/stats.mjs');
  const e = (key, min, date = '2026-01-02') => ({ key, epoch: 1e9 + min * 60, date });
  // Five sessions with transcripts: history says 10 min each, transcripts say 20 min, so the factor is 2.
  const sessions = [];
  const entries = [];
  for (let i = 0; i < 5; i++) { sessions.push({ id: `s${i}`, activeSeconds: 1200 }); entries.push(e(`s${i}`, 0, '2026-01-01'), e(`s${i}`, 10, '2026-01-01')); }
  // One deleted session: 15 min of prompts within the 30 min gap, plus a 2 h gap that does not count.
  entries.push(e('gone', 0), e('gone', 15), e('gone', 135));
  const r = historyHours(entries, sessions);
  assert.equal(r.factor, 2);
  assert.equal(Math.round(r.hours * 60), 30);
  assert.deepEqual([...r.days], ['2026-01-02']);
  assert.equal(r.first, '2026-01-02');
  // Too little overlap to calibrate: the default factor is used.
  assert.equal(historyHours([e('gone', 0), e('gone', 10)], []).factor, 1.5);
});

test('prompts: older Claude Code records without promptSource still count, injections do not', async () => {
  const { isHumanPrompt } = await import('../lib/parse.mjs');
  const u = (content, extra = {}) => ({ type: 'user', message: { content }, ...extra });
  assert.equal(isHumanPrompt(u('arregla el login')), true);
  assert.equal(isHumanPrompt(u([{ type: 'text', text: 'mira esto' }, { type: 'image' }])), true);
  assert.equal(isHumanPrompt(u('[Request interrupted by user]')), true, 'interruptions are counted by the caller');
  for (const t of ['<command-name>/clear</command-name>', '<bash-input>ls</bash-input>', 'Caveat: The messages below', 'This session is being continued from a previous conversation', '[Orca: other chats]']) {
    assert.equal(isHumanPrompt(u(t)), false, t);
  }
  assert.equal(isHumanPrompt(u([{ type: 'tool_result', content: 'x' }])), false);
  assert.equal(isHumanPrompt(u('hola', { promptSource: 'system' })), false);
  assert.equal(isHumanPrompt(u('hola', { promptSource: 'typed' })), true);
});
