// Synthetic stats for --demo: same shape as the real output, no logs read.
import { censor } from './lang.mjs';

// Small deterministic PRNG so the demo is stable between runs.
function rng(seed) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function demoStats({ includePrivate = false } = {}) {
  const r = rng(7);
  const counts = Array.from({ length: 60 }, (_, i) => (i % 9 === 4 ? 0 : Math.round(15 + r() * 120 * (i > 20 ? 1.4 : 0.6))));
  const record = counts.indexOf(Math.max(...counts));
  const dateAt = (i) => new Date(Date.UTC(2026, 9, 5) + i * 864e5).toISOString().slice(0, 10);
  const hourly = Array.from({ length: 24 }, (_, h) => (h < 7 ? Math.round(r() * 20) : Math.round(80 + 200 * Math.exp(-((h - 15) ** 2) / 18))));
  const stats = {
    schema: 1,
    demo: true,
    period: { first: dateAt(0), last: dateAt(59), daysCovered: 60, activeDays: counts.filter(Boolean).length, since: null, until: null },
    volume: { prompts: counts.reduce((a, b) => a + b, 0), sessions: 118, slashCommands: 240, interruptions: 64, compactions: 31, commits: 402 },
    hours: { total: 212.5, perDay: 3.5, wallClock: 171.2, method: 'demo data', turnDurationHours: 160.4 },
    peak: { hour: 15, hourly, weekday: [900, 950, 1000, 940, 870, 300, 180] },
    streak: { longest: { days: 17, start: dateAt(30), end: dateAt(46) }, record: { date: dateAt(record), count: counts[record] }, perDay: { start: dateAt(0), counts } },
    tools: { method: 'demo', top: [{ name: 'Bash', count: 9120 }, { name: 'Read', count: 2210 }, { name: 'Edit', count: 1630 }, { name: 'MCP', count: 740 }, { name: 'Write', count: 388 }], total: 15400, bashShare: 59.2, totalAllAgents: 21000 },
    models: { byMessages: [{ family: 'Opus', messages: 6100, share: 61, outputTokens: 4e6, outputShare: 66 }, { family: 'Sonnet', messages: 2900, share: 29, outputTokens: 1.5e6, outputShare: 25 }, { family: 'Haiku', messages: 1000, share: 10, outputTokens: 5e5, outputShare: 9 }] },
    subagents: { count: 640, perSession: 5.4 },
    skills: { top: [{ name: 'simplify', count: 31 }, { name: 'loop', count: 12 }], total: 120, custom: { invocations: 77, distinct: 5 } },
    commands: { top: [{ name: 'clear', count: 88 }, { name: 'model', count: 25 }], total: 240, custom: { invocations: 127, distinct: 4 } },
    tokens: { input: 2.1e6, output: 6e6, cacheRead: 9.2e8, cacheCreation: 4.1e7, total: 9.7e8, uniqueMessages: 10000, crossCheck: { sessionsCompared: 0, dedupedTotal: 0, costStateTotal: 0, diffPct: null, windowed: false } },
    cost: { totalUSD: 1432.5, byModel: { Opus: 1190, Sonnet: 210, Haiku: 32.5 }, sessionsWithCost: 118 },
    word: { word: 'dale', count: 640, asOpener: 590, shareOfPrompts: 8.1 },
    swears: { total: 21, favorite: { word: 'mierda', censored: censor('mierda'), count: 8, severity: 2 }, strongest: { word: 'malparido', censored: censor('malparido'), count: 2, severity: 5 }, distinct: 6 },
    karma: { polite: 140, thanks: 55, kind: 195, swears: 21, ratio: 9.29, ratioLabel: '9:1', breakdown: { porfa: 120, gracias: 55, please: 20 } },
    rmrf: 37,
    forcePush: 2,
    battle: { messages: 288, days: 9, sessions: 6, compactions: 5, interruptions: 4 },
    archetype: {
      main: { id: 'castor', name: 'El Castor', nameFeminine: 'La Castora', score: 1.2, gatePassed: true, signals: { a_create: 0.08, a_edit: 0.19, cpd: 7.4 } },
      traits: [{ id: 'patron', name: 'El Patrón', nameFeminine: 'La Patrona', score: 0.9, gatePassed: true, signals: { agentsCustom: 210, workflowRuns: 40, delegationPrompts: 55, deliberate: 305, dpd: 3.4, delegR: 0.04 } }, { id: 'gps', name: 'El GPS', nameFeminine: 'La GPS', score: 0.75, gatePassed: false, signals: { pps: 28, tpp: 3.1, avgChars: 120 } }],
      scores: {},
      counters: { commits: 402, why: 120, interruptions: 64, rubberPrompts: 300, rmrf: 37, subagents: 640, longestPromptChars: 4200, lookups: 740 },
      person: {},
    },
    meta: { langSource: 'demo', langPrompts: 9000, sessionFiles: 0 },
  };
  if (includePrivate) {
    stats.private = { note: 'Demo data only.', battle: { label: 'Checkout redesign', ticket: 'DEMO-101', branch: 'feature/demo' }, embarrassing: [{ score: 5, text: 'nooo claude por dios, porque me haces esto' }] };
  }
  return stats;
}
