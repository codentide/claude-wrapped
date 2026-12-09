// Renders the self-contained HTML: injects the stats JSON (plus the template copy) into template/index.html.
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { templateCopy } from './copy.mjs';

const TEMPLATE = join(dirname(fileURLToPath(import.meta.url)), '..', 'template', 'index.html');
const MARKER = '<script id="wrapped-data" type="application/json">__WRAPPED_DATA__</script>';

// JSON that is safe inside <script type="application/json">: "<" and line separators are escaped.
export const safeJson = (obj) => JSON.stringify(obj).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

// `copy` defaults to the template copy; a later step can pass Claude-written lines instead.
// The `private` section is dropped unless includePrivate is true, whatever the stats contain.
export async function renderHtml(stats, { includePrivate = false, copy, template = TEMPLATE } = {}) {
  const data = { ...stats, copy: copy || templateCopy(stats) };
  if (!includePrivate) delete data.private;
  // The template shows the first candidate: move the one Claude picked (copy.weird.pick) to the front.
  const list = data.private?.embarrassing, pick = Number(data.copy?.weird?.pick);
  if (Array.isArray(list) && Number.isInteger(pick) && pick > 0 && pick < list.length) {
    data.private = { ...data.private, embarrassing: [list[pick], ...list.filter((_, i) => i !== pick)] };
  }
  const html = await readFile(template, 'utf8');
  if (!html.includes(MARKER)) throw new Error(`template has no data placeholder: ${template}`);
  return html.replace(MARKER, () => `<script id="wrapped-data" type="application/json">${safeJson(data)}</script>`);
}

export const outputName = (stats) => `claude-wrapped-${(stats.period?.last || new Date().toISOString()).slice(0, 4)}.html`;
