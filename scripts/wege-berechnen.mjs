// Berechnet Seewege von Lejre zu allen Orten über Wasser (und große Flüsse).
// Aufruf: node scripts/wege-berechnen.mjs   (liest src/data/karte.json, schreibt Wege in src/data/orte.json)
import { readFileSync, writeFileSync } from 'node:fs';

const kartePfad = new URL('../src/data/karte.json', import.meta.url);
const ortePfad = new URL('../src/data/orte.json', import.meta.url);
const karte = JSON.parse(readFileSync(kartePfad, 'utf8'));
const orte = JSON.parse(readFileSync(ortePfad, 'utf8'));
const { box } = karte;
const DX = 0.03, DY = 0.018;
const NX = Math.ceil((box.e - box.w) / DX), NY = Math.ceil((box.n - box.s) / DY);
const land = new Uint8Array(NX * NY);
const toX = (lon) => (lon - box.w) / DX, toY = (lat) => (box.n - lat) / DY;

// Land rastern (Zeilen-Füllverfahren)
for (let y = 0; y < NY; y++) {
  const lat = box.n - (y + 0.5) * DY; const xs = [];
  for (const poly of karte.land) {
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [x1, y1] = poly[j], [x2, y2] = poly[i];
      if ((y1 > lat) !== (y2 > lat)) xs.push(x1 + ((lat - y1) * (x2 - x1)) / (y2 - y1));
    }
    xs.push(NaN); // Trenner je Polygon
  }
  // je Polygon getrennt füllen
  let start = 0;
  for (let k = 0; k <= xs.length; k++) {
    if (k === xs.length || Number.isNaN(xs[k])) {
      const seg = xs.slice(start, k).sort((a, b) => a - b);
      for (let m = 0; m + 1 < seg.length; m += 2) {
        const a = Math.max(0, Math.ceil(toX(seg[m]) - 0.5)), b = Math.min(NX - 1, Math.floor(toX(seg[m + 1]) - 0.5));
        for (let x = a; x <= b; x++) land[y * NX + x] = 1;
      }
      start = k + 1;
    }
  }
}
// Seen sind Wasser (in den Landflächen von Natural Earth nicht ausgespart)
for (const poly of karte.seen ?? []) {
  for (let y = 0; y < NY; y++) {
    const lat = box.n - (y + 0.5) * DY; const xs = [];
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [x1, y1] = poly[j], [x2, y2] = poly[i];
      if ((y1 > lat) !== (y2 > lat)) xs.push(x1 + ((lat - y1) * (x2 - x1)) / (y2 - y1));
    }
    xs.sort((a, b) => a - b);
    for (let m = 0; m + 1 < xs.length; m += 2) {
      const a = Math.max(0, Math.ceil(toX(xs[m]) - 0.5)), b = Math.min(NX - 1, Math.floor(toX(xs[m + 1]) - 0.5));
      for (let x = a; x <= b; x++) land[y * NX + x] = 0;
    }
  }
}
// Wasserwege, die in den Kartendaten fehlen (Länge, Breite)
const MUENDUNGEN = [
  [[8.6, 53.95], [9.0, 53.85], [9.4, 53.67], [9.7, 53.56], [9.83, 53.545]], // Unterelbe bis Hamburg
  [[-0.3, 53.7], [-0.65, 53.7], [-0.87, 53.7], [-1.06, 53.8], [-1.08, 53.96]], // Humber und Ouse bis York
  [[18.2, 59.32], [18.07, 59.325], [17.95, 59.33]], // Durchfahrt in den Mälaren (bei Stockholm)
  [[31.4, 58.25], [31.38, 57.9], [31.2, 57.15], [30.53, 56.34], [30.75, 55.75], [31.4, 55.1], [31.88, 54.78], [32.05, 54.78]], // Lowat, Tragestrecke, Dnjepr bei Gnjosdowo
  [[-1.4, 50.8], [-1.35, 50.92], [-1.31, 51.06]], // Itchen bis Winchester
  [[0.0, 49.5], [0.25, 49.44], [0.5, 49.45], [0.8, 49.42], [1.1, 49.44]], // Seinemündung bis Rouen
  [[-2.3, 47.25], [-2.15, 47.28], [-1.9, 47.28], [-1.55, 47.22]], // Loiremündung bis Nantes
  [[-1.25, 45.65], [-1.0, 45.5], [-0.75, 45.3], [-0.6, 45.0], [-0.58, 44.84]], // Gironde und Garonne bis Bordeaux
  [[-6.45, 36.72], [-6.3, 36.85], [-6.15, 37.05], [-6.05, 37.25], [-5.99, 37.39]], // Guadalquivir bis Sevilla
  [[-9.4, 38.66], [-9.25, 38.68], [-9.14, 38.7]], // Tejo bis Lissabon
  [[-6.8, 55.2], [-6.67, 55.13], [-6.55, 54.9], [-6.45, 54.75], [-6.5, 54.6], [-6.58, 54.5], [-6.65, 54.35]], // Bann, Lough Neagh, Blackwater bis Armagh
  [[-9.9, 52.55], [-9.4, 52.6], [-8.9, 52.65], [-8.63, 52.67], [-8.45, 52.8], [-8.3, 53.0], [-8.1, 53.2], [-7.99, 53.33]], // Shannon bis Clonmacnoise
  [[19.8, 54.7], [19.87, 54.62], [19.65, 54.45], [19.5, 54.3], [19.47, 54.17]], // Frisches Haff bis Truso
  [[12.15, 41.72], [12.25, 41.75], [12.45, 41.85], [12.5, 41.9]], // Tibermündung bis Rom
];
// Flüsse als Wasser freischneiden
for (const line of [...karte.fluesse, ...MUENDUNGEN]) {
  for (let i = 1; i < line.length; i++) {
    const [ax, ay] = [toX(line[i - 1][0]), toY(line[i - 1][1])], [bx, by] = [toX(line[i][0]), toY(line[i][1])];
    const n = Math.ceil(Math.hypot(bx - ax, by - ay) * 2) + 1;
    for (let t = 0; t <= n; t++) { const x = Math.floor(ax + ((bx - ax) * t) / n), y = Math.floor(ay + ((by - ay) * t) / n); for (const [ox, oy] of [[0, 0], [1, 0], [0, 1]]) { const xx = x + ox, yy = y + oy; if (xx >= 0 && yy >= 0 && xx < NX && yy < NY) land[yy * NX + xx] = 0; } }
  }
}
const coastPenalty = new Float32Array(NX * NY);
for (let y = 1; y < NY - 1; y++) for (let x = 1; x < NX - 1; x++) {
  let n = 0; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const yy = y + dy, xx = x + dx; if (yy >= 0 && xx >= 0 && yy < NY && xx < NX && land[yy * NX + xx]) n++; }
  coastPenalty[y * NX + x] = n ? 0.4 : 0;
}

function nearestWater(lat, lon) {
  const cx = Math.floor(toX(lon)), cy = Math.floor(toY(lat));
  for (let r = 0; r < 60; r++) for (let dy = -r; dy <= r; dy++) for (let dx = -r; dx <= r; dx++) {
    if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
    const x = cx + dx, y = cy + dy; if (x >= 0 && y >= 0 && x < NX && y < NY && !land[y * NX + x]) return [x, y];
  }
  throw new Error('Kein Wasser bei ' + lat + ',' + lon);
}

const ky = DY; // Seitenlänge Nord-Süd; Ost-West hängt von der Breite ab
const KXZ = new Float32Array(NY).map((_, y) => Math.cos(((box.n - (y + 0.5) * DY) * Math.PI) / 180) * DX);
function astar(s, g) {
  const N = NX * NY, dist = new Float64Array(N).fill(Infinity), prev = new Int32Array(N).fill(-1);
  const si = s[1] * NX + s[0], gi = g[1] * NX + g[0]; dist[si] = 0;
  const heap = [[0, si]];
  const kmin = Math.min(...KXZ);
  const h = (i) => Math.hypot(((i % NX) - g[0]) * kmin, (Math.floor(i / NX) - g[1]) * ky);
  const push = (e) => { heap.push(e); let i = heap.length - 1; while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; } };
  const pop = () => { const top = heap[0], last = heap.pop(); if (heap.length) { heap[0] = last; let i = 0; for (;;) { const l = 2 * i + 1, r = l + 1; let m = i; if (l < heap.length && heap[l][0] < heap[m][0]) m = l; if (r < heap.length && heap[r][0] < heap[m][0]) m = r; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return top; };
  while (heap.length) {
    const [, i] = pop(); if (i === gi) break;
    const x = i % NX, y = Math.floor(i / NX);
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dy) continue; const xx = x + dx, yy = y + dy; if (xx < 0 || yy < 0 || xx >= NX || yy >= NY) continue;
      const j = yy * NX + xx; if (land[j]) continue;
      const nd = dist[i] + Math.hypot(dx * KXZ[yy], dy * ky) * (1 + coastPenalty[j]);
      if (nd < dist[j]) { dist[j] = nd; prev[j] = i; push([nd + h(j), j]); }
    }
  }
  if (prev[gi] < 0) throw new Error('Kein Weg gefunden');
  const path = []; for (let i = gi; i >= 0; i = prev[i]) path.push(i); return path.reverse();
}
function freeLine(a, b) {
  const [ax, ay] = [a % NX, Math.floor(a / NX)], [bx, by] = [b % NX, Math.floor(b / NX)];
  const n = Math.ceil(Math.hypot(bx - ax, by - ay) * 2) + 1;
  for (let t = 0; t <= n; t++) { const x = Math.round(ax + ((bx - ax) * t) / n), y = Math.round(ay + ((by - ay) * t) / n); if (land[y * NX + x]) return false; }
  return true;
}
const cellToLatLon = (i) => [Math.round((box.n - (Math.floor(i / NX) + 0.5) * DY) * 1000) / 1000, Math.round((box.w + ((i % NX) + 0.5) * DX) * 1000) / 1000];

// Wege von jeder möglichen Heimat aus: Dänen (Lejre), Norweger (Kaupang), Schweden (Birka)
const HEIMATEN = ['lejre', 'kaupang', 'birka'];
const wege = {};
for (const heim of HEIMATEN.map((id) => orte.orte.find((o) => o.id === id)))
for (const ziel of orte.orte) {
  if (ziel.id === heim.id) continue;
  let path; try { path = astar(nearestWater(...heim.lage), nearestWater(...ziel.lage)); } catch (e) { throw new Error(ziel.id + ': ' + e.message + ' ' + nearestWater(...ziel.lage) + ' ' + nearestWater(...heim.lage)); }
  const pts = [path[0]]; let k = 0;
  while (k < path.length - 1) { let j = path.length - 1; while (j > k + 1 && !freeLine(path[k], path[j])) j--; pts.push(path[j]); k = j; }
  wege[`${heim.id}>${ziel.id}`] = [heim.lage, ...pts.map(cellToLatLon), ziel.lage];
}
orte.wege = wege;
writeFileSync(ortePfad, JSON.stringify(orte, null, 2) + '\n');
for (const [n, w] of Object.entries(wege)) console.log(n, w.length, 'Punkte');
