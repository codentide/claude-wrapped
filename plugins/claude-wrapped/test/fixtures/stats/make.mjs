// Regenerates the edge-case stats fixtures used by the render tests and the layout checks:
//   node test/fixtures/stats/make.mjs
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { demoStats } from '../../../lib/demo.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const base = () => JSON.parse(JSON.stringify(demoStats({ includePrivate: true })));
const archetype = (id, name, traits = []) => ({ main: { id, name, nameFeminine: name, score: 1, gatePassed: true, signals: {} }, traits, scores: {}, counters: {}, person: {} });

// (a) a tiny user: 1 day, 3 prompts, 0 swears, no subagents, no word of the year.
const tiny = base();
delete tiny.demo;
Object.assign(tiny, {
  period: { first: '2026-12-02', last: '2026-12-02', daysCovered: 1, activeDays: 1, since: null, until: null },
  volume: { prompts: 3, sessions: 1, slashCommands: 0, interruptions: 0, compactions: 0, commits: 0 },
  hours: { total: 0.1, perDay: 0.1, wallClock: 0.1, method: 'fixture', turnDurationHours: 0 },
  streak: { longest: { days: 1, start: '2026-12-02', end: '2026-12-02' }, record: { date: '2026-12-02', count: 3 }, perDay: { start: '2026-12-02', counts: [3] } },
  tools: { method: 'fixture', top: [{ name: 'Bash', count: 2 }], total: 2, bashShare: 100, totalAllAgents: 2 },
  models: { byMessages: [{ family: 'Haiku', messages: 4, share: 100, outputTokens: 900, outputShare: 100 }] },
  subagents: { count: 0, perSession: 0 },
  word: null,
  swears: { total: 0, favorite: null, strongest: null, distinct: 0 },
  karma: { polite: 0, thanks: 0, kind: 0, swears: 0, ratio: null, ratioLabel: null, breakdown: {} },
  rmrf: 0, forcePush: 0, battle: null,
  cost: { totalUSD: 0, byModel: {}, sessionsWithCost: 0 },
  archetype: archetype('turista', 'El Turista'),
});
tiny.private = { note: 'fixture', battle: null, embarrassing: [] };
writeFileSync(join(here, 'tiny.json'), JSON.stringify(tiny, null, 1) + '\n');

// (b) a huge user: 6-digit counts, a 14-letter word of the year, a long archetype name and long private text.
const huge = base();
delete huge.demo;
Object.assign(huge, {
  volume: { prompts: 456789, sessions: 12345, slashCommands: 1, interruptions: 99999, compactions: 12345, commits: 123456 },
  hours: { total: 123456.4, perDay: 18.6, wallClock: 1, method: 'fixture', turnDurationHours: 1 },
  streak: { longest: { days: 365, start: '2026-01-01', end: '2026-12-31' }, record: { date: '2026-06-18', count: 123456 }, perDay: { start: '2026-01-01', counts: Array.from({ length: 365 }, (_, i) => (i % 11 === 0 ? 0 : 20 + ((i * 37) % 400))) } },
  tools: { method: 'fixture', top: [{ name: 'Bash', count: 987654 }, { name: 'MCP', count: 123456 }, { name: 'WebSearch', count: 99999 }, { name: 'NotebookEdit', count: 12345 }, { name: 'AskUserQuestion', count: 1234 }], total: 1300000, bashShare: 76, totalAllAgents: 2000000 },
  models: { byMessages: [{ family: 'Sonnet', messages: 600000, share: 48.6, outputTokens: 1, outputShare: 50 }, { family: 'Opus', messages: 500000, share: 40.5, outputTokens: 1, outputShare: 40 }, { family: 'Haiku', messages: 134000, share: 10.9, outputTokens: 1, outputShare: 10 }] },
  subagents: { count: 123456, perSession: 10 },
  word: { word: 'implementación', count: 123456, asOpener: 1000, shareOfPrompts: 30 },
  swears: { total: 123456, favorite: { word: 'hijueputa', censored: 'hijue@#%ta', count: 99999, severity: 5 }, strongest: { word: 'malparido', censored: 'malp@#%do', count: 12345, severity: 5 }, distinct: 20 },
  karma: { polite: 123456, thanks: 99999, kind: 223455, swears: 123456, ratio: 1.81, ratioLabel: '2:1', breakdown: {} },
  rmrf: 123456, forcePush: 1234,
  battle: { messages: 123456, days: 365, sessions: 99, compactions: 12345, interruptions: 12345 },
  cost: { totalUSD: 123456.78, byModel: {}, sessionsWithCost: 1 },
  archetype: archetype('piloto', 'El Piloto Automático', [{ id: 'porque', name: 'El Pero Por Qué', nameFeminine: 'La Pero Por Qué', score: 1, gatePassed: true, signals: {} }, { id: 'freno', name: 'El Freno de Mano', nameFeminine: 'La Freno de Mano', score: 1, gatePassed: true, signals: {} }]),
});
huge.archetype.counters = { commits: 123456, why: 123456, interruptions: 99999, rubberPrompts: 99999, rmrf: 123456, subagents: 123456, longestPromptChars: 123456, lookups: 99999 };
huge.private = { note: 'fixture', battle: { label: 'Rediseño del carrito de compras por país y moneda', ticket: 'ABCDEFGH-123456', branch: null }, embarrassing: [{ score: 9, text: 'nooooooo claude, otra vez no, ya habíamos quedado en eso mil veces, por favor!!!' }] };
writeFileSync(join(here, 'huge.json'), JSON.stringify(huge, null, 1) + '\n');
