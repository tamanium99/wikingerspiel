// Zeichnet die Karte auf ein Canvas. Kennt die Spielregeln nicht, bekommt nur, was zu zeigen ist.
// Das Land- und Meerbild ist aus Natural-Earth-Daten gemalt (scripts/hintergrund-malen.py).
import karte from '../data/karte.json';
import type { LatLon, Ort } from '../core/daten';
import bildUrl from './bilder/karte.webp';
import nahUrl from './bilder/karte-nah.webp';

/** Ausschnitt des schärferen Bildes für die Nahansicht (gleiche Zahlen wie beim Malen). */
const NAH = { w: -8, e: 24, s: 50, n: 62 };

export interface SchiffAnzeige { lage: LatLon; vor: LatLon; weg: LatLon[]; heim: boolean; /** Schiffe in der Flotte */ anzahl: number }

/** Was auf der Karte bei einem Ort zu sehen ist. */
export type OrtBild = 'halle' | 'markt' | 'kloster' | 'stadt' | 'burg' | 'nachbar' | 'dorf' | 'land' | 'siedlung';

const BREITE0 = 56;
const KX = Math.cos((BREITE0 * Math.PI) / 180);
const FARBE = {
  rand: '#3a2c1c', kueste: 'rgba(70,52,34,0.85)', fluss: 'rgba(70,105,120,0.75)',
  text: '#2e2014', schein: 'rgba(246,238,218,0.85)', heimat: '#9c1f14', weg: '#9c1f14',
  holz: '#6b4423', holzDunkel: '#4a2e17', dach: '#7a4a2a', stein: '#bfb39b', steinDunkel: '#8a7d66', wand: '#e9dcc0',
};

type Punkt = [number, number]; // Länge, Breite

// Rahmen jeder Fläche, damit nur Sichtbares gezeichnet wird
const rahmen = (poly: number[][]) => {
  let w = 999, e = -999, s = 999, n = -999;
  for (const [x, y] of poly) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
  return { w, e, s, n };
};
const LINIEN = [...karte.land, ...karte.seen].map((p) => ({ p, r: rahmen(p), zu: true }))
  .concat(karte.fluesse.map((p) => ({ p, r: rahmen(p), zu: false })));

export class Karte {
  private ctx: CanvasRenderingContext2D;
  private bild = new Image();
  private nah = new Image();
  private mitte: Punkt = [4.8, 55.3];
  private zoom = 1; // Pixel pro Grad Breite
  private zeiger = new Map<number, { x: number; y: number }>();
  private bewegt = 0;
  orte: Ort[] = [];
  bilder: Record<string, OrtBild> = {};
  /** Eingenommene Orte bekommen eine rote Fahne */
  eigene = new Set<string>();
  schiffe: SchiffAnzeige[] = [];
  onOrtGetippt: (id: string) => void = () => {};
  /** Schiffe schaukeln leicht auf den Wellen (Schalter „effekte“) */
  wellen = false;
  /** Ort mit pulsierendem Ring (für Hinweise), null = keiner */
  private hervor: string | null = null;
  /** Fertig gemalte Karte ohne Schiffe, damit bewegte Teile billig neu gezeichnet werden */
  private grund = document.createElement('canvas');
  private laeuft = false;
  private zeit = 0;

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
    this.bild.onload = () => this.zeichnen();
    this.bild.src = bildUrl;
    this.nah.onload = () => this.zeichnen();
    // Das scharfe Bild erst laden, wenn das grobe da ist
    this.bild.addEventListener('load', () => { this.nah.src = nahUrl; }, { once: true });
    new ResizeObserver(() => { this.groesseAnpassen(); this.zeichnen(); }).observe(canvas);
    canvas.addEventListener('pointerdown', (e) => this.runter(e));
    canvas.addEventListener('pointermove', (e) => this.bewegen(e));
    canvas.addEventListener('pointerup', (e) => this.hoch(e));
    canvas.addEventListener('pointercancel', (e) => this.zeiger.delete(e.pointerId));
    canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.zoomen(e.deltaY < 0 ? 1.2 : 1 / 1.2, e.offsetX, e.offsetY);
    }, { passive: false });
  }

  /** Am PC Nordsee und Ostsee zeigen, auf dem Handy erst einmal Dänemark. */
  /** Ausschnitt beim Start: [West, Ost, Süd, Nord], groß für PC, klein fürs Handy */
  ansicht: { pc: number[]; handy: number[] } = { pc: [-3, 14, 51.4, 59], handy: [7.8, 12.6, 53.7, 56.0] };

  startansicht(): void {
    this.groesseAnpassen();
    const [w, e, s, n] = this.canvas.clientWidth >= 700 ? this.ansicht.pc : this.ansicht.handy;
    this.einpassen(w, e, s, n);
    this.zeichnen();
  }

  private einpassen(w: number, e: number, s: number, n: number): void {
    const breite = this.canvas.clientWidth - 40, hoehe = this.canvas.clientHeight - 40;
    this.zoom = Math.min(breite / ((e - w) * KX), hoehe / (n - s));
    this.mitte = [(w + e) / 2, (s + n) / 2];
  }

  private groesseAnpassen(): void {
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(this.canvas.clientWidth * dpr);
    this.canvas.height = Math.round(this.canvas.clientHeight * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  private nachBild(lat: number, lon: number): [number, number] {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    return [w / 2 + (lon - this.mitte[0]) * KX * this.zoom, h / 2 - (lat - this.mitte[1]) * this.zoom];
  }

  private kleinsterZoom(): number {
    const b = karte.box;
    return Math.max(this.canvas.clientWidth / ((b.e - b.w) * KX), this.canvas.clientHeight / (b.n - b.s));
  }

  private zoomen(faktor: number, x: number, y: number): void {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    const lon = this.mitte[0] + (x - w / 2) / (KX * this.zoom);
    const lat = this.mitte[1] - (y - h / 2) / this.zoom;
    const neu = Math.max(this.kleinsterZoom(), Math.min(320, this.zoom * faktor));
    this.mitte = [lon - (x - w / 2) / (KX * neu), lat + (y - h / 2) / neu];
    this.zoom = neu;
    this.begrenzen();
    this.zeichnen();
  }

  /** Die Karte bleibt immer im Bild, man schaut nie ins Leere. */
  private begrenzen(): void {
    const b = karte.box;
    const halbB = this.canvas.clientWidth / 2 / (KX * this.zoom), halbH = this.canvas.clientHeight / 2 / this.zoom;
    const klemm = (v: number, a: number, z: number) => (a > z ? (a + z) / 2 : Math.max(a, Math.min(z, v)));
    this.mitte[0] = klemm(this.mitte[0], b.w + halbB, b.e - halbB);
    this.mitte[1] = klemm(this.mitte[1], b.s + halbH, b.n - halbH);
  }

  private runter(e: PointerEvent): void {
    this.canvas.setPointerCapture(e.pointerId);
    this.zeiger.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
    this.bewegt = 0;
  }

  private bewegen(e: PointerEvent): void {
    const alt = this.zeiger.get(e.pointerId);
    if (!alt) return;
    if (this.zeiger.size === 2) {
      const [a, b] = [...this.zeiger.values()];
      const vorher = Math.hypot(a.x - b.x, a.y - b.y);
      this.zeiger.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
      const [c, d] = [...this.zeiger.values()];
      const nachher = Math.hypot(c.x - d.x, c.y - d.y);
      if (vorher > 0) this.zoomen(nachher / vorher, (c.x + d.x) / 2, (c.y + d.y) / 2);
      this.bewegt += 10;
      return;
    }
    const dx = e.offsetX - alt.x, dy = e.offsetY - alt.y;
    this.bewegt += Math.abs(dx) + Math.abs(dy);
    this.zeiger.set(e.pointerId, { x: e.offsetX, y: e.offsetY });
    this.mitte = [this.mitte[0] - dx / (KX * this.zoom), this.mitte[1] + dy / this.zoom];
    this.begrenzen();
    this.zeichnen();
  }

  private hoch(e: PointerEvent): void {
    const war = this.zeiger.get(e.pointerId);
    this.zeiger.delete(e.pointerId);
    if (!war || this.bewegt > 8 || this.zeiger.size > 0) return;
    let best: Ort | null = null, bestD = 30;
    for (const o of this.orte) {
      const [x, y] = this.nachBild(o.lage[0], o.lage[1]);
      const d = Math.hypot(x - e.offsetX, y - e.offsetY);
      if (d < bestD) { bestD = d; best = o; }
    }
    if (best) this.onOrtGetippt(best.id);
  }

  // ---------- Zeichnen ----------

  /** Einen Ort mit pulsierendem Ring zeigen (null: keinen). */
  hervorheben(id: string | null): void {
    if (this.hervor === id) return;
    this.hervor = id;
    this.zeichnen();
  }

  /** Sanft so schwenken und zoomen, dass alle genannten Orte zu sehen sind. */
  hinfahren(ids: string[], dauerMs = 1200): void {
    const lagen = ids.map((id) => this.orte.find((o) => o.id === id)?.lage).filter((l): l is LatLon => !!l);
    if (!lagen.length) return;
    // rechts mehr Rand, denn dort stehen die Namen neben den Orten
    const breite = this.canvas.clientWidth - 200, hoehe = this.canvas.clientHeight - 160;
    const lat = lagen.map((l) => l[0]), lon = lagen.map((l) => l[1]);
    const w = Math.min(...lon), e = Math.max(...lon), s = Math.min(...lat), n = Math.max(...lat);
    const zielZoom = Math.min(this.zoom, breite / Math.max(0.5, (e - w) * KX), hoehe / Math.max(0.5, n - s));
    const von = { m: [...this.mitte] as Punkt, z: this.zoom };
    const zz = Math.max(this.kleinsterZoom(), zielZoom);
    const zu = { m: [(w + e) / 2 + 40 / (zz * KX), (s + n) / 2] as Punkt, z: zz };
    const t0 = performance.now();
    const schritt = (t: number) => {
      const a = Math.min(1, (t - t0) / dauerMs), k = a < 0.5 ? 2 * a * a : 1 - Math.pow(-2 * a + 2, 2) / 2;
      this.zoom = von.z * Math.pow(zu.z / von.z, k);
      this.mitte = [von.m[0] + (zu.m[0] - von.m[0]) * k, von.m[1] + (zu.m[1] - von.m[1]) * k];
      this.zeichnen();
      if (a < 1) requestAnimationFrame(schritt);
    };
    requestAnimationFrame(schritt);
  }

  /** Wo ein Ort gerade auf dem Bildschirm liegt (Pixel in der Karte), oder null. */
  bildPunkt(id: string): [number, number] | null {
    const o = this.orte.find((x) => x.id === id);
    return o ? this.nachBild(o.lage[0], o.lage[1]) : null;
  }

  zeichnen(): void {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    // Alles Ruhende auf eine zweite Leinwand malen, Schiffe und Ring kommen danach obendrauf
    const haupt = this.ctx;
    const skala = this.canvas.width / w;
    if (this.grund.width !== this.canvas.width || this.grund.height !== this.canvas.height) {
      this.grund.width = this.canvas.width; this.grund.height = this.canvas.height;
    }
    const g = this.grund.getContext('2d');
    if (g) { g.setTransform(skala, 0, 0, skala, 0, 0); this.ctx = g; }
    try { this.grundZeichnen(w, h); } finally { this.ctx = haupt; }
    this.obenZeichnen();
    this.anstossen();
  }

  /** Bewegte Teile: Schiffe, Ring, Rand und Windrose über die fertige Karte. */
  private obenZeichnen(): void {
    const { ctx } = this;
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    if (!w || !h) return;
    this.zeit = performance.now();
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(this.grund, 0, 0);
    ctx.restore();
    for (const s of this.schiffe) {
      // eine Flotte: weitere Schiffe leicht versetzt dahinter
      for (let i = Math.min(s.anzahl, 4) - 1; i > 0; i--) this.schiffZeichnen(s, -i * 9, i * 7);
      this.schiffZeichnen(s);
    }
    this.ringZeichnen(w, h);
    this.schattenRand(w, h);
    this.windrose(w, h);
  }

  private braucht(): boolean {
    return (this.wellen && this.schiffe.length > 0) || !!this.hervor;
  }

  /** Bewegung: höchstens etwa 25 Bilder pro Sekunde, nur solange etwas schaukelt oder pulsiert. */
  private anstossen(): void {
    if (this.laeuft || !this.braucht()) return;
    this.laeuft = true;
    let letzt = 0;
    const schritt = (t: number) => {
      if (!this.braucht()) { this.laeuft = false; return; }
      if (t - letzt > 38 && !document.hidden) { letzt = t; this.obenZeichnen(); }
      requestAnimationFrame(schritt);
    };
    requestAnimationFrame(schritt);
  }

  /** Pulsierender Ring um den hervorgehobenen Ort; liegt er außerhalb, ein Pfeil am Rand. */
  private ringZeichnen(w: number, h: number): void {
    if (!this.hervor) return;
    const p = this.bildPunkt(this.hervor);
    if (!p) return;
    const { ctx } = this;
    const [x, y] = p;
    const t = this.zeit / 1000;
    ctx.save();
    const rand = 28;
    if (x < 0 || y < 0 || x > w || y > h) {
      const cx = Math.max(rand, Math.min(w - rand, x)), cy = Math.max(rand, Math.min(h - rand, y));
      ctx.translate(cx, cy);
      ctx.rotate(Math.atan2(y - cy, x - cx));
      ctx.translate(Math.sin(t * 5) * 4, 0);
      ctx.fillStyle = '#f2c14e'; ctx.strokeStyle = '#5a1a10'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(16, 0); ctx.lineTo(-10, -12); ctx.lineTo(-4, 0); ctx.lineTo(-10, 12); ctx.closePath();
      ctx.fill(); ctx.stroke();
      ctx.restore();
      return;
    }
    for (const k of [0, 0.5]) {
      const a = (t * 0.7 + k) % 1;
      ctx.strokeStyle = `rgba(242,193,78,${(1 - a) * 0.95})`;
      ctx.lineWidth = 1 + 3 * (1 - a);
      ctx.beginPath(); ctx.arc(x, y, 14 + a * 34, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(156,31,20,0.9)';
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.arc(x, y, 17, 0, Math.PI * 2); ctx.stroke();
    // hüpfender Pfeil über dem Ort
    const py = y - 46 - Math.abs(Math.sin(t * 3)) * 8;
    ctx.fillStyle = '#f2c14e'; ctx.strokeStyle = '#5a1a10'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x, py + 14); ctx.lineTo(x - 11, py); ctx.lineTo(x - 4, py); ctx.lineTo(x - 4, py - 10);
    ctx.lineTo(x + 4, py - 10); ctx.lineTo(x + 4, py); ctx.lineTo(x + 11, py); ctx.closePath();
    ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  private grundZeichnen(w: number, h: number): void {
    const { ctx } = this;
    this.begrenzen();
    ctx.fillStyle = FARBE.rand;
    ctx.fillRect(0, 0, w, h);
    const b = karte.box;
    const [x1, y1] = this.nachBild(b.n, b.w), [x2, y2] = this.nachBild(b.s, b.e);
    if (this.bild.complete && this.bild.naturalWidth) {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(this.bild, x1, y1, x2 - x1, y2 - y1);
      if (this.zoom > 90 && this.nah.complete && this.nah.naturalWidth) {
        const [a1, b1] = this.nachBild(NAH.n, NAH.w), [a2, b2] = this.nachBild(NAH.s, NAH.e);
        ctx.drawImage(this.nah, a1, b1, a2 - a1, b2 - b1);
      }
    } else {
      ctx.fillStyle = '#a9b9b6';
      ctx.fillRect(x1, y1, x2 - x1, y2 - y1);
    }
    this.linienZeichnen(w, h);
    this.wegeZeichnen();
    this.orteZeichnen(w, h);
  }

  private linienZeichnen(w: number, h: number): void {
    const { ctx } = this;
    const lonW = this.mitte[0] - w / 2 / (KX * this.zoom), lonE = this.mitte[0] + w / 2 / (KX * this.zoom);
    const latN = this.mitte[1] + h / 2 / this.zoom, latS = this.mitte[1] - h / 2 / this.zoom;
    const kueste = new Path2D(), fluss = new Path2D();
    for (const { p, r, zu } of LINIEN) {
      if (r.e < lonW || r.w > lonE || r.n < latS || r.s > latN) continue;
      const ziel = zu ? kueste : fluss;
      p.forEach(([lon, lat], i) => {
        const [x, y] = this.nachBild(lat, lon);
        if (i === 0) ziel.moveTo(x, y); else ziel.lineTo(x, y);
      });
      if (zu) ziel.closePath();
    }
    ctx.lineJoin = 'round';
    ctx.strokeStyle = FARBE.kueste;
    ctx.lineWidth = Math.max(0.8, Math.min(1.6, this.zoom / 140));
    ctx.stroke(kueste);
    ctx.strokeStyle = FARBE.fluss;
    ctx.lineWidth = Math.max(0.8, Math.min(2.2, this.zoom / 110));
    ctx.stroke(fluss);
  }

  private wegeZeichnen(): void {
    const { ctx } = this;
    for (const s of this.schiffe) {
      ctx.beginPath();
      s.weg.forEach(([lat, lon], i) => {
        const [x, y] = this.nachBild(lat, lon);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.setLineDash([2, 6]);
      ctx.lineCap = 'round';
      ctx.strokeStyle = 'rgba(156,31,20,0.8)';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }

  private groesse(): number {
    return Math.max(0.95, Math.min(1.6, this.zoom / 110));
  }

  private orteZeichnen(w: number, h: number): void {
    const { ctx } = this;
    const g = this.groesse();
    const sichtbar = this.orte
      .map((o) => ({ o, p: this.nachBild(o.lage[0], o.lage[1]) }))
      .filter(({ p: [x, y] }) => x > -60 && y > -60 && x < w + 60 && y < h + 60)
      .sort((a, b) => a.p[1] - b.p[1]);
    for (const { o, p: [x, y] } of sichtbar) {
      this.ortsbild(this.bilder[o.id] ?? 'dorf', x, y, g);
      if (this.eigene.has(o.id)) this.eigeneFahne(x, y, g);
    }
    ctx.textBaseline = 'middle';
    for (const { o, p: [x, y] } of sichtbar) {
      const gross = o.art === 'heimat' || (o.staerke ?? 0) >= 4;
      ctx.font = `${gross ? '700' : '600'} ${Math.round((gross ? 15 : 13) * Math.min(1.15, g))}px Georgia, 'Times New Roman', serif`;
      const links = o.schild === 'links';
      ctx.textAlign = links ? 'right' : 'left';
      const tx = links ? x - 15 * g : x + 15 * g, ty = y - 2 * g;
      ctx.lineWidth = 3.5;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = FARBE.schein;
      ctx.strokeText(o.name, tx, ty);
      ctx.fillStyle = o.art === 'heimat' ? FARBE.heimat : FARBE.text;
      ctx.fillText(o.name, tx, ty);
    }
    ctx.textAlign = 'left';
  }

  /** Kleine gezeichnete Bildchen für jeden Ort. */
  private ortsbild(art: OrtBild, x: number, y: number, g: number): void {
    const { ctx } = this;
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(g, g);
    // Bodenschatten
    ctx.fillStyle = 'rgba(40,25,10,0.25)';
    ctx.beginPath();
    ctx.ellipse(0, 4, 13, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 1;
    ctx.strokeStyle = FARBE.holzDunkel;
    const haus = (hx: number, hy: number, b: number, hoch: number, dach = FARBE.dach) => {
      ctx.fillStyle = FARBE.wand;
      ctx.fillRect(hx - b / 2, hy - hoch, b, hoch);
      ctx.strokeRect(hx - b / 2, hy - hoch, b, hoch);
      ctx.fillStyle = dach;
      ctx.beginPath();
      ctx.moveTo(hx - b / 2 - 1.5, hy - hoch);
      ctx.lineTo(hx, hy - hoch - b * 0.6);
      ctx.lineTo(hx + b / 2 + 1.5, hy - hoch);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    };
    const fahne = (fx: number, fy: number, farbe: string) => {
      ctx.strokeStyle = FARBE.holzDunkel;
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(fx, fy); ctx.lineTo(fx, fy - 16); ctx.stroke();
      ctx.fillStyle = farbe;
      ctx.beginPath(); ctx.moveTo(fx, fy - 16); ctx.lineTo(fx + 9, fy - 13); ctx.lineTo(fx, fy - 10); ctx.closePath(); ctx.fill();
      ctx.lineWidth = 1;
    };
    switch (art) {
      case 'halle': { // Königshalle mit geschwungenem Dach und Giebelköpfen
        ctx.fillStyle = FARBE.holz;
        ctx.beginPath();
        ctx.moveTo(-13, 3); ctx.lineTo(-11, -5); ctx.lineTo(11, -5); ctx.lineTo(13, 3); ctx.closePath();
        ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#5a3a20';
        ctx.beginPath();
        ctx.moveTo(-15, -4); ctx.quadraticCurveTo(0, -17, 15, -4); ctx.quadraticCurveTo(0, -10, -15, -4);
        ctx.fill(); ctx.stroke();
        ctx.strokeStyle = '#c9a25a'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(-14, -5); ctx.lineTo(-17, -10); ctx.moveTo(14, -5); ctx.lineTo(17, -10); ctx.stroke();
        ctx.fillStyle = '#e8c27a'; ctx.fillRect(-2, -3, 4, 6);
        fahne(16, -6, FARBE.heimat);
        break;
      }
      case 'markt':
        haus(-6, 3, 8, 6); haus(5, 3, 9, 7); haus(-1, -3, 7, 5);
        fahne(11, -2, '#2f5d50');
        break;
      case 'nachbar':
        haus(-6, 3, 8, 6); haus(5, 3, 9, 7);
        fahne(11, -1, '#2b4c7e');
        break;
      case 'dorf':
        haus(-4, 3, 8, 5); haus(6, 3, 7, 5);
        break;
      case 'kloster': { // Kirche mit Turm und Kreuz
        haus(-3, 3, 14, 7, '#8a5a3a');
        ctx.fillStyle = FARBE.wand;
        ctx.fillRect(4, -10, 6, 13); ctx.strokeRect(4, -10, 6, 13);
        ctx.fillStyle = '#8a5a3a';
        ctx.beginPath(); ctx.moveTo(3, -10); ctx.lineTo(7, -16); ctx.lineTo(11, -10); ctx.closePath(); ctx.fill(); ctx.stroke();
        ctx.strokeStyle = '#d8b25a'; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(7, -16); ctx.lineTo(7, -22); ctx.moveTo(4.5, -19.5); ctx.lineTo(9.5, -19.5); ctx.stroke();
        break;
      }
      case 'stadt':
      case 'burg': { // Mauer mit Türmen; Burg größer und mit Fahne
        const breit = art === 'burg' ? 15 : 12;
        haus(-3, -3, 7, 5); haus(5, -2, 6, 5);
        ctx.fillStyle = FARBE.stein; ctx.strokeStyle = FARBE.steinDunkel;
        ctx.fillRect(-breit, -2, breit * 2, 6); ctx.strokeRect(-breit, -2, breit * 2, 6);
        for (const tx of [-breit, 0, breit]) {
          ctx.fillRect(tx - 3, -8, 6, 12); ctx.strokeRect(tx - 3, -8, 6, 12);
          ctx.fillStyle = FARBE.steinDunkel;
          for (const z of [-3, 0.5]) ctx.fillRect(tx + z, -10, 2.5, 2);
          ctx.fillStyle = FARBE.stein;
        }
        if (art === 'burg') fahne(0, -10, '#c9a227');
        break;
      }
      case 'land': // unbesiedeltes Land: Pflock mit Wimpel
        ctx.strokeStyle = FARBE.holzDunkel; ctx.lineWidth = 1.5;
        ctx.setLineDash([2, 2]);
        ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.stroke();
        ctx.setLineDash([]);
        fahne(0, 3, '#d9c9a3');
        break;
      case 'siedlung':
        haus(-4, 3, 8, 5, '#6b7a4a'); haus(6, 3, 7, 5, '#6b7a4a');
        fahne(10, 0, FARBE.heimat);
        break;
    }
    ctx.restore();
  }

  private eigeneFahne(x: number, y: number, g: number): void {
    const { ctx } = this;
    ctx.save(); ctx.translate(x - 12 * g, y); ctx.scale(g, g);
    ctx.strokeStyle = '#2f1d0e'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(0, 2); ctx.lineTo(0, -24); ctx.stroke();
    ctx.fillStyle = FARBE.heimat;
    ctx.beginPath(); ctx.moveTo(0, -24); ctx.lineTo(13, -20); ctx.lineTo(0, -15); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  private schiffZeichnen(s: SchiffAnzeige, versatzX = 0, versatzY = 0): void {
    const { ctx } = this;
    const [x0, y0] = this.nachBild(s.lage[0], s.lage[1]);
    const x = x0 + versatzX, y = y0 + versatzY;
    const [vx, vy] = this.nachBild(s.vor[0], s.vor[1]);
    const winkel = Math.atan2(vy - y0, vx - x0);
    const links = Math.cos(winkel) < 0;
    const g = this.groesse() * 1.1;
    ctx.save();
    ctx.translate(x, y);
    // Kielwasser hinter dem Schiff
    ctx.save();
    ctx.rotate(winkel);
    ctx.strokeStyle = 'rgba(255,255,255,0.55)';
    ctx.lineWidth = 1.2;
    for (const seite of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(-6 * g, seite * 2 * g); ctx.quadraticCurveTo(-16 * g, seite * 4 * g, -26 * g, seite * 7 * g); ctx.stroke();
    }
    ctx.restore();
    if (this.wellen) {
      // leichter Wellengang: auf und ab, ein wenig schaukeln, kleine Wellen am Rumpf
      const phase = this.zeit / 650 + versatzX * 0.37 + s.lage[1] * 5;
      ctx.translate(0, Math.sin(phase) * 1.6 * g);
      ctx.rotate(Math.sin(phase * 0.8 + 1) * 0.06);
      ctx.strokeStyle = 'rgba(255,255,255,0.6)';
      ctx.lineWidth = 1;
      const v = ((this.zeit / 900) % 1) * 6;
      for (const dx of [-12, 2]) {
        ctx.beginPath(); ctx.arc((dx + v) * g, 6 * g, 3 * g, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
      }
    }
    ctx.scale(links ? -g : g, g);
    // Rumpf mit Drachenkopf vorn und Schwanz hinten
    ctx.fillStyle = '#5b3a1e';
    ctx.strokeStyle = '#2f1d0e';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(-14, -3);
    ctx.quadraticCurveTo(-13, 5, 0, 5);
    ctx.quadraticCurveTo(13, 5, 14, -3);
    ctx.quadraticCurveTo(16, -8, 18, -10);
    ctx.quadraticCurveTo(19, -12, 17, -12);
    ctx.lineTo(13, -2);
    ctx.lineTo(-12, -2);
    ctx.quadraticCurveTo(-16, -7, -18, -9);
    ctx.quadraticCurveTo(-17, -5, -14, -3);
    ctx.closePath();
    ctx.fill(); ctx.stroke();
    // Schilde an der Reling
    const schilde = ['#c9a227', '#9c1f14', '#e9dcc0', '#2f5d50', '#9c1f14'];
    schilde.forEach((f, i) => {
      ctx.fillStyle = f;
      ctx.beginPath(); ctx.arc(-8 + i * 4, -1, 1.8, 0, Math.PI * 2); ctx.fill();
    });
    // Mast und gestreiftes Segel
    ctx.fillStyle = '#3b2412';
    ctx.fillRect(-0.8, -22, 1.6, 21);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(-9, -20); ctx.quadraticCurveTo(0, -22, 9, -20); ctx.lineTo(8, -6); ctx.quadraticCurveTo(0, -4, -8, -6); ctx.closePath();
    ctx.clip();
    for (let i = 0; i < 6; i++) { ctx.fillStyle = i % 2 ? '#efe4c8' : '#a8281d'; ctx.fillRect(-10 + i * 3.4, -23, 3.4, 20); }
    ctx.restore();
    ctx.strokeStyle = '#2f1d0e';
    ctx.beginPath();
    ctx.moveTo(-9, -20); ctx.quadraticCurveTo(0, -22, 9, -20); ctx.lineTo(8, -6); ctx.quadraticCurveTo(0, -4, -8, -6); ctx.closePath();
    ctx.stroke();
    ctx.restore();
  }

  /** Dunkler Rand wie bei einer alten, vergilbten Karte. */
  private schattenRand(w: number, h: number): void {
    const { ctx } = this;
    const v = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.45, w / 2, h / 2, Math.hypot(w, h) * 0.62);
    v.addColorStop(0, 'rgba(60,40,15,0)');
    v.addColorStop(1, 'rgba(60,40,15,0.35)');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, w, h);
  }

  /** Windrose in der Ecke, zeigt nach Norden. */
  private windrose(w: number, h: number): void {
    const { ctx } = this;
    const r = Math.min(34, Math.min(w, h) * 0.08);
    ctx.save();
    ctx.translate(12 + r, h - 12 - r);
    ctx.globalAlpha = 0.85;
    ctx.strokeStyle = '#4a3420';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, r * 0.62, 0, Math.PI * 2); ctx.stroke();
    for (let i = 0; i < 8; i++) {
      const lang = i % 2 === 0;
      const l = lang ? r : r * 0.55, b = lang ? r * 0.16 : r * 0.12;
      ctx.save();
      ctx.rotate((i * Math.PI) / 4);
      ctx.fillStyle = i === 0 ? '#9c1f14' : lang ? '#4a3420' : '#8a7356';
      ctx.beginPath(); ctx.moveTo(0, -l); ctx.lineTo(b, 0); ctx.lineTo(0, 0); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#efe4c8';
      ctx.beginPath(); ctx.moveTo(0, -l); ctx.lineTo(-b, 0); ctx.lineTo(0, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
      ctx.restore();
    }
    ctx.fillStyle = '#4a3420';
    ctx.font = `700 ${Math.round(r * 0.42)}px Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'bottom';
    ctx.fillText('N', 0, -r - 1);
    ctx.restore();
    ctx.textAlign = 'start';
  }
}
