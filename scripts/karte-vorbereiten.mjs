// Bereitet die Küsten- und Flussdaten von Natural Earth (gemeinfrei) für die Karte auf.
// Aufruf: node scripts/karte-vorbereiten.mjs <land.geojson> <rivers.geojson> <lakes.geojson>
import { readFileSync, writeFileSync } from 'node:fs';

const [landPath, riverPath, lakePath] = process.argv.slice(2);
// Gleicher Ausschnitt wie das gemalte Kartenbild (scripts/hintergrund-malen.py)
const BOX = { w: -26, e: 38, s: 34, n: 67 };
const TOL = 0.015;

function clipPoly(pts) {
  const edges = [
    (p) => p[0] >= BOX.w, (p) => p[0] <= BOX.e, (p) => p[1] >= BOX.s, (p) => p[1] <= BOX.n,
  ];
  const inter = [
    (a, b) => [BOX.w, a[1] + ((b[1] - a[1]) * (BOX.w - a[0])) / (b[0] - a[0])],
    (a, b) => [BOX.e, a[1] + ((b[1] - a[1]) * (BOX.e - a[0])) / (b[0] - a[0])],
    (a, b) => [a[0] + ((b[0] - a[0]) * (BOX.s - a[1])) / (b[1] - a[1]), BOX.s],
    (a, b) => [a[0] + ((b[0] - a[0]) * (BOX.n - a[1])) / (b[1] - a[1]), BOX.n],
  ];
  let out = pts;
  for (let i = 0; i < 4; i++) {
    const input = out; out = [];
    if (!input.length) break;
    for (let j = 0; j < input.length; j++) {
      const cur = input[j], prev = input[(j + input.length - 1) % input.length];
      const ci = edges[i](cur), pi = edges[i](prev);
      if (ci) { if (!pi) out.push(inter[i](prev, cur)); out.push(cur); }
      else if (pi) out.push(inter[i](prev, cur));
    }
  }
  return out;
}

function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length); keep[0] = keep[pts.length - 1] = 1;
  const stack = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop(); let max = 0, idx = -1;
    const [x1, y1] = pts[a], [x2, y2] = pts[b]; const dx = x2 - x1, dy = y2 - y1; const len = Math.hypot(dx, dy) || 1e-12;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs(dy * pts[i][0] - dx * pts[i][1] + x2 * y1 - y2 * x1) / len;
      if (d > max) { max = d; idx = i; }
    }
    if (max > tol) { keep[idx] = 1; stack.push([a, idx], [idx, b]); }
  }
  return pts.filter((_, i) => keep[i]);
}

const r = (p) => [Math.round(p[0] * 1000) / 1000, Math.round(p[1] * 1000) / 1000];
const inBox = (p) => p[0] >= BOX.w && p[0] <= BOX.e && p[1] >= BOX.s && p[1] <= BOX.n;

const land = [];
for (const f of JSON.parse(readFileSync(landPath, 'utf8')).features) {
  const g = f.geometry; const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  for (const poly of polys) {
    const ring = poly[0];
    const c = clipPoly(ring);
    if (c.length < 3) continue;
    const m = Math.floor(c.length / 2);
    const s = [...simplify(c.slice(0, m + 1), TOL).slice(0, -1), ...simplify([...c.slice(m), c[0]], TOL).slice(0, -1)];
    if (s.length >= 3) land.push(s.map(r));
  }
}

// Historische Korrektur: Der Limfjord war zur Wikingerzeit im Westen geschlossen.
// Der Durchbruch bei Agger/Thyborøn entstand erst 1825 bei einer Sturmflut.
land.push([[8.24, 56.81], [8.29, 56.79], [8.29, 56.64], [8.2, 56.56], [8.12, 56.55], [8.16, 56.64], [8.21, 56.74]]);

// Große Seen (für Wege und Küstenlinien)
const seen = [];
for (const f of JSON.parse(readFileSync(lakePath, 'utf8')).features) {
  if ((f.properties.scalerank ?? 9) > 4) continue;
  const g = f.geometry; const polys = g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
  for (const poly of polys) {
    const c = clipPoly(poly[0]);
    if (c.length < 3) continue;
    const m = Math.floor(c.length / 2);
    const s = [...simplify(c.slice(0, m + 1), TOL).slice(0, -1), ...simplify([...c.slice(m), c[0]], TOL).slice(0, -1)];
    if (s.length >= 3) seen.push(s.map(r));
  }
}

const wanted = new Set(['Elbe', 'Rhine', 'Rhein', 'Weser', 'Ems', 'Oder', 'Thames', 'Tyne', 'Trent', 'Lek', 'Waal', 'Maas', 'Vistula', 'Wisła', 'Göta älv', 'Glomma',
  'Seine', 'Loire', 'Garonne', 'Shannon', 'Daugava', 'Neva', 'Svir', 'Volkhov', 'Msta', 'Dnipro', 'Tevere', 'Rhône', 'Guadalquivir', 'Mosel', 'Tajo', 'Tejo']);
const rivers = [];
for (const f of JSON.parse(readFileSync(riverPath, 'utf8')).features) {
  const name = f.properties.name || f.properties.name_en || '';
  if (!wanted.has(name)) continue; // auch Linien durch Stauseen und Seen (z. B. Dnjepr)
  const g = f.geometry; const lines = g.type === 'LineString' ? [g.coordinates] : g.coordinates;
  for (const line of lines) {
    let seg = [];
    for (const p of line) {
      if (inBox(p)) seg.push(p); else { if (seg.length > 1) rivers.push(seg); seg = []; }
    }
    if (seg.length > 1) rivers.push(seg);
  }
}
const riversOut = rivers.map((l) => simplify(l, TOL).map(r)).filter((l) => l.length > 1);

writeFileSync(new URL('../src/data/karte.json', import.meta.url), JSON.stringify({ quelle: 'Natural Earth (gemeinfrei)', box: BOX, land, seen, fluesse: riversOut }));
console.log('Landflächen:', land.length, 'Seen:', seen.length, 'Punkte:', land.reduce((a, l) => a + l.length, 0), 'Flussstücke:', riversOut.length);
