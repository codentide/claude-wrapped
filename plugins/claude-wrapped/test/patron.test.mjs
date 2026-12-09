// Patron = deliberate delegation (custom agents, Workflow runs, prompts that ask for it), not subagent volume.
process.env.TZ = 'UTC';
import assert from 'node:assert/strict';
import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { classify } from '../lib/archetypes.mjs';
import { isBuiltinAgentType } from '../lib/builtins.mjs';
import { isDelegationPrompt } from '../lib/lang.mjs';
import { buildStats } from '../lib/stats.mjs';

// Builds a ~/.claude-like root with one main session. `launches` are tool names/types, `prompts` human texts.
async function fixture({ launches = [], prompts = [] }) {
  const root = await mkdtemp(join(tmpdir(), 'wrapped-patron-'));
  const dir = join(root, 'projects', '-p');
  await mkdir(dir, { recursive: true });
  const id = '33333333-3333-4333-8333-333333333333';
  const lines = [];
  let n = 0;
  const ts = () => `2026-03-0${1 + (n++ % 2)}T10:${String(n % 60).padStart(2, '0')}:00Z`;
  for (const text of prompts) {
    lines.push({ type: 'user', timestamp: ts(), sessionId: id, promptSource: 'typed', origin: { kind: 'human' }, message: { role: 'user', content: text } });
  }
  launches.forEach((l, i) => {
    const block = l === 'Workflow'
      ? { type: 'tool_use', id: `t${i}`, name: 'Workflow', input: { script: 'x' } }
      : { type: 'tool_use', id: `t${i}`, name: l.tool || 'Agent', input: l.type === undefined ? {} : { subagent_type: l.type } };
    lines.push({ type: 'assistant', timestamp: ts(), sessionId: id, message: { id: `m${i}`, role: 'assistant', content: [block] } });
  });
  await writeFile(join(dir, `${id}.jsonl`), lines.map((l) => JSON.stringify(l)).join('\n') + '\n');
  return root;
}
const rep = (n, x) => Array.from({ length: n }, () => x);
const counters = async (f) => (await buildStats({ root: await fixture(f) })).archetype.counters;

test('launch counting: built-in vs custom vs workflow', async () => {
  const c = await counters({
    launches: [{ type: 'Explore' }, { type: 'general-purpose' }, { type: 'Plan' }, { type: undefined }, { tool: 'Task', type: 'claude-code-guide' },
      { type: 'my-reviewer' }, { type: 'plug:reviewer' }, 'Workflow', 'Workflow', 'Workflow'],
    prompts: ['hola'],
  });
  assert.equal(c.agentsAuto, 6); // plugin agents (plug:reviewer) count as automatic
  assert.equal(c.agentsCustom, 1);
  assert.equal(c.workflowRuns, 3);
  assert.equal(isBuiltinAgentType('EXPLORE'), true);
  assert.equal(isBuiltinAgentType('x:y'), true);
});

test('default output never carries custom agent names', async () => {
  const s = await buildStats({ root: await fixture({ launches: [{ type: 'acme-secret-agent' }], prompts: ['hola'] }) });
  assert.ok(!JSON.stringify(s).includes('acme-secret-agent'));
});

test('delegation prompts: positives', () => {
  for (const t of ['Usa subagentes para revisar esto', 'lanzá 3 agentes en paralelo', 'run these in parallel', 'Delegalo a un agente', 'fan out the search',
    'orquesta el trabajo', 'use a few workers to scan the repo', 'ejecuta el workflow de review', 'spawn several agents', 'dividilo en varios agentes', 'launch a subagent']) {
    assert.ok(isDelegationPrompt(t), t);
  }
});

test('delegation prompts: negatives', () => {
  for (const t of ['el agente de soporte no respondió', 'read the agent SDK docs', 'service workers fail in prod', 'el workflow de GitHub falla', 'corre los tests',
    'the parallel lines in css', 'revisá el workflow de CI', 'quiero un agente inmobiliario', 'explore the repo', 'x '.repeat(900) + 'subagentes']) {
    assert.ok(!isDelegationPrompt(t), t.slice(0, 40));
  }
});

const base = { prompts: 1000, chars: 100000, rubber: 0, why: 0, polite: 0, thanks: 0, swears: 0, slash: 0, interruptions: 0, rmrf: 0, forcePush: 0, commits: 0, turnMs: 0,
  compactions: 0, toolErrors: 0, sessions: 100, activeDays: 40, hours: 50, night: 0.05, dawn: 0.05, weekend: 0.1, fri: 0.2, longestStreak: 5,
  tools: { Read: 100, Bash: 100 }, act: { nav: 100, other: 100 }, subagents: 0, agentsAuto: 0, agentsCustom: 0, workflowRuns: 0, delegationPrompts: 0 };

test('heavy Explore user (many auto subagents) is NOT Patron', () => {
  const r = classify({ ...base, subagents: 2000, agentsAuto: 2000 });
  assert.notEqual(r.main.id, 'patron');
  assert.ok(!r.traits.some((t) => t.id === 'patron'));
  assert.equal(r.scores.patron, 0);
});

test('user with custom agents and workflows IS Patron, and exposes the new signals', () => {
  const r = classify({ ...base, subagents: 500, agentsAuto: 100, agentsCustom: 300, workflowRuns: 60, delegationPrompts: 20 });
  assert.equal(r.main.id, 'patron');
  assert.equal(r.main.gatePassed, true);
  assert.deepEqual(Object.keys(r.main.signals), ['agentsCustom', 'workflowRuns', 'delegationPrompts', 'deliberate', 'dpd', 'delegR']);
  assert.equal(r.main.signals.deliberate, 380);
});

test('gate: needs 20 deliberate actions and a rate (per day or per prompt)', () => {
  const g = (o) => classify({ ...base, ...o }).scores.patron > 0 && classify({ ...base, ...o }).main.id === 'patron';
  assert.equal(g({ workflowRuns: 19, activeDays: 1 }), false); // below 20
  assert.equal(g({ workflowRuns: 30, activeDays: 40 }), false); // 0.75/day and 0.03% of prompts
  assert.equal(g({ workflowRuns: 60, activeDays: 40 }), true); // 1.5/day
  assert.equal(g({ delegationPrompts: 30, workflowRuns: 0, activeDays: 400 }), true); // 3% of prompts
});
