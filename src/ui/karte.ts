// Zeichnet die Karte auf ein Canvas. Kennt die Spielregeln nicht, bekommt nur, was zu zeigen ist.
import karte from '../data/karte.json';
import landschaft from '../data/landschaft.json';
import type { LatLon, Ort } from '../core/daten';

export interface SchiffAnzeige { lage: LatLon; weg: LatLon[]; heim: boolean }

const BREITE0 = 56;
const KX = Math.cos((BREITE0 * Math.PI) / 180);
const FARBE = {
  meer: '#c9d6d3', rand: '#d8ccb0', land: '#e9dcbc', kueste: '#8a7356', fluss: '#7c98a8',
  punkt: '#5b2c1d', text: '#3b2a1a', heimat: '#8c1c13', handel: '#2f5d50', weg: '#8c1c13',
};

type Punkt = [number, number]; // Länge, Breite

function innen(p: Punkt, poly: number[][]): boolean {
  let c = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

const RAHMEN = karte.land.map((poly) => {
  let w = 999, e = -999, s = 999, n = -999;
  for (const [x, y] of poly) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
  return { w, e, s, n };
});
function istLand(p: Punkt): boolean {
  return karte.land.some((poly, i) => { const r = RAHMEN[i]; return p[0] >= r.w && p[0] <= r.e && p[1] >= r.s && p[1] <= r.n && innen(p, poly); });
}

// Kleiner fester Zufall, damit Bäume und Wellen bei jedem Öffnen gleich liegen.
function zufall(i: number): number { const x = Math.sin(i * 12.9898) * 43758.5453; return x - Math.floor(x); }

/** Bäume, Berge und Wellen werden einmal beim Start verteilt. */
function verzierungen(): { baeume: Punkt[]; berge: { p: Punkt; g: number }[]; wellen: Punkt[] } {
  const baeume: Punkt[] = [];
  let k = 0;
  for (const wald of landschaft.waelder) {
    let w = 999, e = -999, s = 999, n = -999;
    for (const [x, y] of wald) { w = Math.min(w, x); e = Math.max(e, x); s = Math.min(s, y); n = Math.max(n, y); }
    for (let y = s; y <= n; y += 0.11) for (let x = w; x <= e; x += 0.19) {
      const p: Punkt = [x + (zufall(k++) - 0.5) * 0.14, y + (zufall(k++) - 0.5) * 0.08];
      if (innen(p, wald) && istLand(p)) baeume.push(p);
    }
  }
  const berge: { p: Punkt; g: number }[] = [];
  for (const zug of landschaft.gebirge) {
    for (let i = 1; i < zug.length; i++) {
      const [a, b] = [zug[i - 1], zug[i]];
      const schritte = Math.max(1, Math.round(Math.hypot((b[0] - a[0]) * 0.56, b[1] - a[1]) / 0.12));
      for (let j = 0; j < schritte; j++) {
        const t = j / schritte;
        for (const seite of [-1, 0, 1]) {
          const p: Punkt = [a[0] + (b[0] - a[0]) * t + seite * 0.12 + (zufall(k++) - 0.5) * 0.1, a[1] + (b[1] - a[1]) * t + seite * 0.05 + (zufall(k++) - 0.5) * 0.06];
          if (seite !== 0 && zufall(k++) < 0.45) continue;
          if (istLand(p)) berge.push({ p, g: seite === 0 ? 1 : 0.7 });
        }
      }
    }
  }
  berge.sort((x, y) => y.p[1] - x.p[1]); // hintere zuerst zeichnen
  const wellen: Punkt[] = [];
  const b = karte.box;
  for (let y = b.s + 0.3; y < b.n; y += 0.55) for (let x = b.w + 0.3; x < b.e; x += 1.1) {
    const p: Punkt = [x + (zufall(k++) - 0.5) * 0.7, y + (zufall(k++) - 0.5) * 0.3];
    if (!istLand(p) && !istLand([p[0] + 0.25, p[1]]) && !istLand([p[0] - 0.25, p[1]])) wellen.push(p);
  }
  return { baeume, berge, wellen };
}

export class Karte {
  private zier = verzierungen();
  private ctx: CanvasRenderingContext2D;
  private mitte: [number, number] = [4.8, 55.3]; // Länge, Breite
  private zoom = 1; // Pixel pro Grad Länge (wird beim Start gesetzt)
  private zeiger = new Map<number, { x: number; y: number }>();
  private bewegt = 0;
  orte: Ort[] = [];
  schiffe: SchiffAnzeige[] = [];
  onOrtGetippt: (id: string) => void = () => {};

  constructor(private canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext('2d')!;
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

  /** Am PC alle Orte zeigen, auf dem Handy erst einmal Dänemark und die Ostsee. */
  startansicht(): void {
    this.groesseAnpassen();
    if (this.canvas.clientWidth >= 700) this.einpassen(-2.5, 12.8, 51.6, 56.2);
    else this.einpassen(7.8, 12.6, 53.7, 56.0);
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

  private zoomen(faktor: number, x: number, y: number): void {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    const lon = this.mitte[0] + (x - w / 2) / (KX * this.zoom);
    const lat = this.mitte[1] - (y - h / 2) / this.zoom;
    const neu = Math.max(40, Math.min(900, this.zoom * faktor));
    this.mitte = [lon - (x - w / 2) / (KX * neu), lat + (y - h / 2) / neu];
    this.zoom = neu;
    this.begrenzen();
    this.zeichnen();
  }

  private begrenzen(): void {
    const b = karte.box;
    this.mitte[0] = Math.max(b.w, Math.min(b.e, this.mitte[0]));
    this.mitte[1] = Math.max(b.s, Math.min(b.n, this.mitte[1]));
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
    let best: Ort | null = null, bestD = 28;
    for (const o of this.orte) {
      const [x, y] = this.nachBild(o.lage[0], o.lage[1]);
      const d = Math.hypot(x - e.offsetX, y - e.offsetY);
      if (d < bestD) { bestD = d; best = o; }
    }
    if (best) this.onOrtGetippt(best.id);
  }

  zeichnen(): void {
    const { ctx } = this;
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    ctx.fillStyle = FARBE.rand;
    ctx.fillRect(0, 0, w, h);
    const b = karte.box;
    const [x1, y1] = this.nachBild(b.n, b.w), [x2, y2] = this.nachBild(b.s, b.e);
    ctx.fillStyle = FARBE.meer;
    ctx.fillRect(x1, y1, x2 - x1, y2 - y1);

    // Erst alle Küstenlinien, dann jede Landfläche einzeln füllen (überlappende Flächen bleiben Land).
    ctx.strokeStyle = FARBE.kueste;
    ctx.lineWidth = 2;
    for (const poly of karte.land) { this.flaeche(poly); ctx.stroke(); }
    ctx.fillStyle = FARBE.land;
    for (const poly of karte.land) { this.flaeche(poly); ctx.fill(); }

    this.verzierungZeichnen();

    ctx.beginPath();
    for (const linie of karte.fluesse) {
      linie.forEach(([lon, lat], i) => {
        const [x, y] = this.nachBild(lat, lon);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
    }
    ctx.strokeStyle = FARBE.fluss;
    ctx.lineWidth = 1.5;
    ctx.stroke();

    for (const s of this.schiffe) {
      ctx.beginPath();
      s.weg.forEach(([lat, lon], i) => {
        const [x, y] = this.nachBild(lat, lon);
        if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
      });
      ctx.setLineDash([5, 5]);
      ctx.strokeStyle = FARBE.weg;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.font = '600 13px Georgia, serif';
    ctx.textBaseline = 'middle';
    for (const o of this.orte) {
      const [x, y] = this.nachBild(o.lage[0], o.lage[1]);
      const farbe = o.art === 'heimat' ? FARBE.heimat : o.handel ? FARBE.handel : FARBE.punkt;
      ctx.fillStyle = farbe;
      if (o.art !== 'heimat' && o.handel) {
        ctx.fillRect(x - 5, y - 5, 10, 10);
      } else {
        ctx.beginPath();
        ctx.arc(x, y, o.art === 'heimat' ? 7 : 5, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(245,238,220,0.9)';
      ctx.strokeText(o.name, x + 9, y);
      ctx.fillStyle = FARBE.text;
      ctx.fillText(o.name, x + 9, y);
    }

    for (const s of this.schiffe) {
      const [x, y] = this.nachBild(s.lage[0], s.lage[1]);
      this.schiffZeichnen(x, y);
    }
  }

  private verzierungZeichnen(): void {
    const { ctx } = this;
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    const sichtbar = (x: number, y: number) => x > -20 && y > -20 && x < w + 20 && y < h + 20;
    const g = Math.max(0.55, Math.min(1.4, this.zoom / 160)); // Größe der Zeichen je nach Zoom
    const dicht = this.zoom < 110 ? 2 : 1; // weit weg nur jedes zweite Zeichen

    // Wellen
    ctx.strokeStyle = 'rgba(90,120,130,0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    this.zier.wellen.forEach(([lon, lat], i) => {
      if (i % dicht) return;
      const [x, y] = this.nachBild(lat, lon);
      if (!sichtbar(x, y)) return;
      const l = 7 * g;
      ctx.moveTo(x - l, y);
      ctx.quadraticCurveTo(x - l / 2, y - 3 * g, x, y);
      ctx.quadraticCurveTo(x + l / 2, y + 3 * g, x + l, y);
    });
    ctx.stroke();

    // Wälder: kleine Nadelbäume
    this.zier.baeume.forEach(([lon, lat], i) => {
      if (i % dicht) return;
      const [x, y] = this.nachBild(lat, lon);
      if (!sichtbar(x, y)) return;
      const s = 5 * g;
      ctx.fillStyle = '#7a8a5c';
      ctx.beginPath();
      ctx.moveTo(x, y - 2.2 * s);
      ctx.lineTo(x + s, y);
      ctx.lineTo(x - s, y);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#6a5a40';
      ctx.fillRect(x - 0.6, y, 1.2, s * 0.5);
    });

    // Gebirge: Bergspitzen mit Schattenseite
    for (const { p: [lon, lat], g: gr } of this.zier.berge) {
      const [x, y] = this.nachBild(lat, lon);
      if (!sichtbar(x, y)) continue;
      const s = 9 * g * gr;
      ctx.fillStyle = '#d9c9a3';
      ctx.beginPath();
      ctx.moveTo(x - s, y);
      ctx.lineTo(x, y - 1.2 * s);
      ctx.lineTo(x + s, y);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#b4a07a';
      ctx.beginPath();
      ctx.moveTo(x, y - 1.2 * s);
      ctx.lineTo(x + s, y);
      ctx.lineTo(x + s * 0.15, y);
      ctx.closePath();
      ctx.fill();
      ctx.strokeStyle = '#7d6648';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x - s, y);
      ctx.lineTo(x, y - 1.2 * s);
      ctx.lineTo(x + s, y);
      ctx.stroke();
    }
  }

  private flaeche(poly: number[][]): void {
    const { ctx } = this;
    ctx.beginPath();
    poly.forEach(([lon, lat], i) => {
      const [x, y] = this.nachBild(lat, lon);
      if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
    });
    ctx.closePath();
  }

  private schiffZeichnen(x: number, y: number): void {
    const { ctx } = this;
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = '#5b3a1e';
    ctx.beginPath();
    ctx.moveTo(-11, 0);
    ctx.quadraticCurveTo(0, 8, 11, 0);
    ctx.lineTo(13, -4);
    ctx.lineTo(8, -1);
    ctx.lineTo(-8, -1);
    ctx.lineTo(-13, -4);
    ctx.closePath();
    ctx.fill();
    ctx.fillRect(-0.8, -15, 1.6, 14);
    ctx.fillStyle = '#b8322a';
    ctx.fillRect(-7, -14, 14, 10);
    ctx.fillStyle = '#efe4c8';
    ctx.fillRect(-7, -10, 14, 2);
    ctx.restore();
  }
}
