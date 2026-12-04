// TEST ONLY: back-fills synthetic history so trend charts can be eyeballed locally.
import { readFile, writeFile } from 'node:fs/promises';
const p = process.argv[2];
const h = JSON.parse(await readFile(p, 'utf8'));
const last = h[h.length - 1];
const out = [];
for (let d = 60; d >= 1; d--) {
  const date = new Date(Date.now() - d * 86400000).toISOString().slice(0, 10);
  const wobble = Math.sin(d / 5) * 3 + (d % 7 === 0 ? -6 : 0);
  const pm = Math.min(100, Math.round(92 + wobble)), pd = Math.min(100, Math.round(97 + wobble / 2));
  out.push({ ...last, date, checkedAt: date + 'T14:00:00Z', alerts: 0,
    health: Math.round(80 + wobble),
    scores: { mobile: { ...last.scores.mobile, performance: pm }, desktop: { ...last.scores.desktop, performance: pd } },
    metrics: { ...last.metrics, mobile: { ...last.metrics.mobile, lcp: 1600 - wobble * 120 } },
    counts: { ...last.counts, brokenLinks: d > 30 ? 1 : 3, consoleErrors: d > 20 ? 0 : 1 } });
}
await writeFile(p, JSON.stringify([...out, last]));
console.log(`seeded ${out.length} synthetic days`);
