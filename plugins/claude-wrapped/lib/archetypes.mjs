// Archetype rules (v3), ported from lab/classify.py. Pure functions over a "person" feature
// object so they can be unit-tested without logs.
// Order of evaluation: extremes first; else the best-scoring slot among those that pass their
// gate; else the best slot with score >= .7; else the wildcard "todoterreno".

export const longestStreak = (dates) => {
  const ds = [...new Set(dates)].sort().map((d) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 864e5);
  let best = 0, run = 0, bestEnd = -1;
  ds.forEach((d, i) => {
    run = i && d === ds[i - 1] + 1 ? run + 1 : 1;
    if (run > best) { best = run; bestEnd = i; }
  });
  const iso = (n) => new Date(n * 864e5).toISOString().slice(0, 10);
  return best ? { days: best, start: iso(ds[bestEnd - best + 1]), end: iso(ds[bestEnd]) } : { days: 0, start: null, end: null };
};

const c = (x) => Math.max(0, Math.min(2, x));
const mean = (...xs) => xs.reduce((a, b) => a + b, 0) / xs.length;

// Display names (masculine / feminine) and ids, matching the mock's ARCHS keys.
export const ARCHETYPES = {
  patron: ['El Patrón', 'La Patrona'], piloto: ['El Piloto Automático', 'La Piloto Automática'],
  gps: ['El GPS', 'La GPS'], biblia: ['La Biblia', 'La Biblia'], porque: ['El Pero Por Qué', 'La Pero Por Qué'],
  freno: ['El Freno de Mano', 'La Freno de Mano'], bombero: ['El Bombero', 'La Bombera'],
  castor: ['El Castor', 'La Castora'], kamikaze: ['El Kamikaze', 'La Kamikaze'], sabueso: ['El Sabueso', 'La Sabuesa'],
  titere: ['El Títere', 'El Títere'], todoterreno: ['El Todoterreno', 'La Todoterreno'],
  vampiro: ['El Vampiro', 'La Vampira'], inquilino: ['El Inquilino', 'La Inquilina'], pancito: ['El Pancito', 'El Pancito'],
  turista: ['El Turista', 'La Turista'],
};

// Derived features from the merged person-level numbers.
export function derive(p) {
  const tools = p.tools || {};
  const act = p.act || {};
  const T = Object.values(tools).reduce((a, b) => a + b, 0) || 1;
  const sh = (k) => (tools[k] || 0) / T;
  const pr = Math.max(p.prompts, 1);
  const sessions = Math.max(p.sessions, 1);
  const activeDays = Math.max(p.activeDays, 1);
  const d = {
    tpp: T / pr, avgChars: p.chars / pr, pps: p.prompts / sessions, sps: p.subagents / sessions,
    intr: p.interruptions / pr, whyR: p.why / pr, court: (p.polite + p.thanks) / pr,
    cpd: p.commits / activeDays, hpd: p.hours / activeDays,
    risk: (p.rmrf + 10 * p.forcePush) / activeDays,
    // Proxy for "time the agents worked alone": subagents per prompt (their turn time is not logged).
    auto: p.subagents / pr / 0.2,
    look: sh('WebSearch') + sh('WebFetch') + sh('mcp'), nav: sh('Read') + sh('Grep') + sh('Glob'),
    // Deliberate delegation: custom agents the user configured, Workflow runs (opt-in) and prompts that ask for it.
    // Built-in launches (Explore, general-purpose...) are Claude's own choice and do not count.
    deliberate: (p.agentsCustom || 0) + (p.workflowRuns || 0) + (p.delegationPrompts || 0),
    dpd: ((p.agentsCustom || 0) + (p.workflowRuns || 0) + (p.delegationPrompts || 0)) / activeDays,
    delegR: (p.delegationPrompts || 0) / pr,
    bash: sh('Bash'), mcp: sh('mcp'), swearR: p.swears / pr, errR: p.toolErrors / T, rubR: p.rubber / pr,
  };
  const A = Object.values(act).reduce((a, b) => a + b, 0) || 1;
  for (const k of ['nav', 'edit', 'create', 'test', 'ops', 'look']) d['a_' + k] = (act[k] || 0) / A;
  return d;
}

// Each rule: gate, score and `signals` (the derived/person keys that decide it, reported with the result).
const SLOTS = {
  piloto: { gate: (p, d) => d.tpp >= 12 && d.pps <= 15 && d.intr <= 0.03, score: (p, d) => mean(c(d.tpp / 20), c(8 / d.pps)), signals: ['tpp', 'pps', 'intr'] },
  gps: { gate: (p, d) => d.pps >= 30 && d.tpp <= 6 && d.avgChars <= 150, score: (p, d) => mean(c(d.pps / 50), c(4 / Math.max(d.tpp, 0.1))), signals: ['pps', 'tpp', 'avgChars'] },
  biblia: { gate: (p, d) => d.avgChars >= 400, score: (p, d) => d.avgChars / 500, signals: ['avgChars'] },
  porque: { gate: (p, d) => d.whyR >= 0.1 && d.a_edit + d.a_create <= 0.12, score: (p, d) => d.whyR / 0.12, signals: ['whyR', 'a_edit', 'a_create'] },
  freno: { gate: (p, d) => d.intr >= 0.06 || d.a_test >= 0.08, score: (p, d) => Math.max(d.intr / 0.09, d.a_test / 0.12), signals: ['intr', 'a_test'] },
  bombero: { gate: (p, d) => d.a_nav >= 0.5 && d.errR >= 0.04 && d.a_edit >= d.a_create, score: (p, d) => mean(c(d.a_nav / 0.6), c(d.errR / 0.06)), signals: ['a_nav', 'errR', 'a_edit', 'a_create'] },
  castor: { gate: (p, d) => d.a_create + d.a_edit >= 0.2 && d.cpd >= 2, score: (p, d) => mean(c((d.a_create + d.a_edit) / 0.25), c(d.cpd / 5)), signals: ['a_create', 'a_edit', 'cpd'] },
  kamikaze: { gate: (p, d) => d.risk >= 1 && d.a_ops >= 0.2, score: (p, d) => mean(c(d.risk / 4), c(d.a_ops / 0.35)), signals: ['risk', 'a_ops'] },
  patron: { gate: (p, d) => d.deliberate >= 20 && (d.dpd >= 1.5 || d.delegR >= 0.03), score: (p, d) => mean(c(d.dpd / 3), c(d.delegR / 0.06)), signals: ['agentsCustom', 'workflowRuns', 'delegationPrompts', 'deliberate', 'dpd', 'delegR'] },
  titere: { gate: (p, d) => d.rubR >= 0.15 && d.avgChars <= 200, score: (p, d) => d.rubR / 0.25, signals: ['rubR', 'avgChars'] },
  sabueso: { gate: (p, d) => d.cpd < 0.5 && d.a_look >= 0.2, score: (p, d) => d.a_look / 0.35, signals: ['cpd', 'a_look'] },
};
const EXTREMES = {
  vampiro: { gate: (p) => p.night >= 0.35, score: (p) => p.night / 0.4, signals: ['night'] },
  inquilino: { gate: (p, d) => d.hpd >= 8 && p.longestStreak >= 21 && p.weekend >= 0.25, score: (p, d) => mean(c(d.hpd / 8), c(p.longestStreak / 30), c(p.weekend / 0.286)), signals: ['hpd', 'longestStreak', 'weekend'] },
  pancito: { gate: (p, d) => d.court >= 0.3 && d.swearR <= 0.01 && d.intr <= 0.03, score: (p, d) => d.court / 0.4, signals: ['court', 'swearR', 'intr'] },
};
// Patron sits late on purpose: a tie goes to the earlier slot, and delegation should not win by priority.
const ORDER = ['titere', 'kamikaze', 'biblia', 'freno', 'porque', 'sabueso', 'castor', 'patron', 'bombero', 'gps', 'piloto'];
const round = (x) => (Number.isFinite(x) ? Math.round(x * 1000) / 1000 : x);

export function classify(p, minPrompts = 50) {
  if (p.prompts < minPrompts) {
    return { main: { id: 'turista', name: ARCHETYPES.turista[0], nameFeminine: ARCHETYPES.turista[1], score: 0, signals: { prompts: p.prompts } }, traits: [], scores: {} };
  }
  const d = derive(p);
  const pick = (k, rules) => Object.fromEntries(rules[k].signals.map((s) => [s, round(s in d ? d[s] : p[s])]));
  const scores = Object.fromEntries(Object.entries(SLOTS).map(([k, r]) => [k, c(r.score(p, d))]));
  let ok = Object.keys(SLOTS).filter((k) => SLOTS[k].gate(p, d));
  if (!ok.length) ok = Object.keys(SLOTS).filter((k) => scores[k] >= 0.7);
  const ext = Object.keys(EXTREMES).filter((k) => EXTREMES[k].gate(p, d)).map((k) => [k, c(EXTREMES[k].score(p, d))]);

  let id, rules, score;
  if (ext.length) {
    // Highest score; ties go to the earlier extreme.
    ext.sort((a, b) => b[1] - a[1] || Object.keys(EXTREMES).indexOf(a[0]) - Object.keys(EXTREMES).indexOf(b[0]));
    [id, score] = ext[0];
    rules = EXTREMES;
  } else if (ok.length) {
    ok.sort((a, b) => scores[b] - scores[a] || ORDER.indexOf(a) - ORDER.indexOf(b));
    id = ok[0];
    score = scores[id];
    rules = SLOTS;
  } else {
    id = 'todoterreno';
    score = 0;
    rules = { todoterreno: { signals: [] } };
  }
  const traits = Object.entries(scores)
    .filter(([k, v]) => v >= 0.7 && k !== id)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 2)
    .map(([k, v]) => ({ id: k, name: ARCHETYPES[k][0], nameFeminine: ARCHETYPES[k][1], score: round(v), gatePassed: SLOTS[k].gate(p, d), signals: pick(k, SLOTS) }));
  return {
    main: { id, name: ARCHETYPES[id][0], nameFeminine: ARCHETYPES[id][1], score: round(score), gatePassed: id === 'todoterreno' ? false : rules[id].gate(p, d), signals: pick(id, rules) },
    traits,
    scores: Object.fromEntries(Object.entries(scores).map(([k, v]) => [k, round(v)])),
  };
}
