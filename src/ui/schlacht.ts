// Zeigt eine Schlacht von oben und nimmt Befehle an. Die Regeln stecken in core/schlacht.ts.
import werte from '../data/schlacht.json';
import {
  befehlen, flussY, radius, type SchlachtStand, schlachtWeiter, staerke, type Trupp, ueberlebende,
} from '../core/schlacht';
import { t } from '../i18n/text';

const F = werte.feld;

export interface SchlachtEnde { sieg: boolean; ueberlebende: number }

const FARBEN = {
  wir: { koerper: '#7a3b1e', schild: ['#b3261e', '#e0b33a', '#b3261e', '#efe4c8'] },
  feind: { koerper: '#3e4a5e', schild: ['#2b4c7e', '#d9d4c5', '#2b4c7e', '#5a7fa8'] },
};

function zufallFolge(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

export class SchlachtAnsicht {
  private huelle: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private grund: HTMLCanvasElement;
  private gewaehlt: number | null = null;
  private pause = false;
  private tempo = 1;
  private letzte = 0;
  private laeuft = true;
  private fertig = false;
  private animation = 0;

  constructor(
    private s: SchlachtStand,
    private titel: string,
    private onEnde: (e: SchlachtEnde) => void,
    private schnell = false,
  ) {
    this.huelle = document.createElement('div');
    this.huelle.id = 'schlacht';
    this.huelle.innerHTML = `
      <div class="s-oben"><b>${titel}</b> <span id="s-stand"></span></div>
      <canvas id="s-feld"></canvas>
      <div id="s-hinweis" class="s-hinweis">${t('schlacht.hinweis')}</div>
      <div class="s-befehle">
        <button data-b="halten">${t('schlacht.halten')}</button>
        <button data-b="schildwall">${t('schlacht.schildwall')}</button>
        <button data-b="rueckzug">${t('schlacht.rueckzug')}</button>
      </div>
      <div class="s-befehle">
        <button id="s-alle">${t('schlacht.alleAngriff')}</button>
        <button id="s-pause">${t('schlacht.pause')}</button>
        ${schnell ? '<button id="s-tempo">3×</button>' : ''}
        <button id="s-rechnen">${t('schlacht.ausrechnen')}</button>
      </div>
      <div id="s-ende" hidden></div>`;
    document.body.appendChild(this.huelle);
    this.canvas = this.huelle.querySelector('#s-feld')!;
    this.ctx = this.canvas.getContext('2d')!;
    this.grund = this.grundMalen();
    this.knoepfe();
    new ResizeObserver(() => this.groesse()).observe(this.canvas);
    this.canvas.addEventListener('pointerdown', (e) => this.tippen(e));
    this.letzte = performance.now();
    const schleife = (jetzt: number) => {
      if (!this.laeuft) return;
      const dt = Math.min(0.25, (jetzt - this.letzte) / 1000);
      this.letzte = jetzt;
      if (!this.pause && !this.s.ende) schlachtWeiter(this.s, dt * this.tempo);
      this.animation += dt;
      this.zeichnen();
      if (this.s.ende && !this.fertig) this.endeZeigen();
      requestAnimationFrame(schleife);
    };
    requestAnimationFrame(schleife);
  }

  private knoepfe(): void {
    this.huelle.querySelectorAll<HTMLButtonElement>('[data-b]').forEach((b) => b.addEventListener('click', () => {
      if (this.gewaehlt === null) { this.hinweis(t('schlacht.erstWaehlen')); return; }
      const art = b.dataset.b as 'halten' | 'schildwall' | 'rueckzug';
      befehlen(this.s, this.gewaehlt, { art });
    }));
    this.huelle.querySelector('#s-alle')!.addEventListener('click', () => {
      for (const tr of this.s.trupps) {
        if (tr.seite !== 'wir' || tr.zustand !== 'kaempft') continue;
        const ziel = this.naechsterFeind(tr);
        if (ziel) befehlen(this.s, tr.id, { art: 'angreifen', ziel: ziel.id });
      }
    });
    const p = this.huelle.querySelector<HTMLButtonElement>('#s-pause')!;
    p.addEventListener('click', () => {
      this.pause = !this.pause;
      p.textContent = this.pause ? t('schlacht.weiter') : t('schlacht.pause');
      p.classList.toggle('an', this.pause);
    });
    this.huelle.querySelector('#s-tempo')?.addEventListener('click', (e) => {
      this.tempo = this.tempo === 1 ? 3 : 1;
      (e.target as HTMLButtonElement).classList.toggle('an', this.tempo > 1);
    });
    this.huelle.querySelector('#s-rechnen')!.addEventListener('click', () => {
      schlachtWeiter(this.s, 1200, true);
      if (!this.s.ende) this.s.ende = { sieg: false };
    });
  }

  private naechsterFeind(tr: Trupp): Trupp | null {
    let best: Trupp | null = null, bd = Infinity;
    for (const o of this.s.trupps) {
      if (o.seite === 'wir' || o.zustand !== 'kaempft') continue;
      const d = Math.hypot(o.x - tr.x, o.y - tr.y);
      if (d < bd) { bd = d; best = o; }
    }
    return best;
  }

  private hinweis(text: string): void {
    this.huelle.querySelector('#s-hinweis')!.textContent = text;
  }

  private groesse(): void {
    const dpr = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(this.canvas.clientWidth * dpr);
    this.canvas.height = Math.round(this.canvas.clientHeight * dpr);
  }

  /** Feld in Bildschirmpunkten: Maßstab und Verschiebung */
  private mass(): { m: number; ox: number; oy: number } {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    const m = Math.min(w / F.breite, h / F.hoehe);
    return { m, ox: (w - F.breite * m) / 2, oy: (h - F.hoehe * m) / 2 };
  }

  private tippen(e: PointerEvent): void {
    if (this.s.ende) return;
    const { m, ox, oy } = this.mass();
    const x = (e.offsetX - ox) / m, y = (e.offsetY - oy) / m;
    const unter = (seite: 'wir' | 'feind') => this.s.trupps
      .filter((tr) => tr.seite === seite && tr.zustand === 'kaempft')
      .map((tr) => ({ tr, d: Math.hypot(tr.x - x, tr.y - y) }))
      .filter(({ tr, d }) => d < radius(tr) + 22 / m * 0.6 + 12)
      .sort((a, b) => a.d - b.d)[0]?.tr;
    const eigener = unter('wir');
    if (eigener) {
      this.gewaehlt = eigener.id;
      this.hinweis(t('schlacht.gewaehlt', { art: t('truppe.' + eigener.art), mann: Math.round(eigener.mann) }));
      return;
    }
    if (this.gewaehlt === null) { this.hinweis(t('schlacht.erstWaehlen')); return; }
    const feind = unter('feind');
    if (feind) befehlen(this.s, this.gewaehlt, { art: 'angreifen', ziel: feind.id });
    else befehlen(this.s, this.gewaehlt, { art: 'gehen', x: Math.max(10, Math.min(F.breite - 10, x)), y: Math.max(10, Math.min(F.hoehe - 10, y)) });
  }

  private endeZeigen(): void {
    this.fertig = true;
    const sieg = this.s.ende!.sieg;
    const leben = ueberlebende(this.s);
    const el = this.huelle.querySelector<HTMLDivElement>('#s-ende')!;
    el.hidden = false;
    el.innerHTML = `<h2>${t(sieg ? 'schlacht.sieg' : 'schlacht.niederlage')}</h2>
      <p>${t('schlacht.ergebnis', { leben, tote: Math.round(this.s.trupps.filter((x) => x.seite === 'wir').reduce((a, x) => a + x.start, 0)) - leben })}</p>
      <button id="s-zurueck" class="haupt">${t('schlacht.zurKarte')}</button>`;
    el.querySelector('#s-zurueck')!.addEventListener('click', () => {
      this.laeuft = false;
      this.huelle.remove();
      this.onEnde({ sieg, ueberlebende: leben });
    });
  }

  // ---------- Zeichnen ----------

  /** Gras, Hügel, Wald, Fluss, Mauer und Strand werden einmal vorgemalt. */
  private grundMalen(): HTMLCanvasElement {
    const g = this.s.gelaende;
    const c = document.createElement('canvas');
    const Q = 1.6; // etwas feiner als das Feld
    c.width = F.breite * Q; c.height = F.hoehe * Q;
    const x = c.getContext('2d')!;
    x.scale(Q, Q);
    const zf = zufallFolge(this.s.seed);
    // Gras mit Flecken und Halmen
    const gras = x.createLinearGradient(0, 0, 0, F.hoehe);
    gras.addColorStop(0, '#7f9450'); gras.addColorStop(1, '#93a35c');
    x.fillStyle = gras; x.fillRect(0, 0, F.breite, F.hoehe);
    for (let i = 0; i < 160; i++) {
      x.fillStyle = `rgba(${zf() < 0.5 ? '60,80,30' : '170,170,90'},${0.03 + zf() * 0.05})`;
      x.beginPath(); x.arc(zf() * F.breite, zf() * F.hoehe, 30 + zf() * 70, 0, Math.PI * 2); x.fill();
    }
    x.strokeStyle = 'rgba(50,70,25,0.35)'; x.lineWidth = 0.8;
    for (let i = 0; i < 2600; i++) {
      const gx = zf() * F.breite, gy = zf() * F.hoehe;
      x.beginPath(); x.moveTo(gx, gy); x.lineTo(gx + (zf() - 0.5) * 3, gy - 3 - zf() * 3); x.stroke();
    }
    // Hügel mit Höhenlinien und Schatten
    for (const h of g.huegel) {
      const v = x.createRadialGradient(h.x - h.r * 0.3, h.y - h.r * 0.3, h.r * 0.1, h.x, h.y, h.r);
      v.addColorStop(0, 'rgba(225,215,150,0.55)'); v.addColorStop(0.7, 'rgba(150,150,80,0.25)'); v.addColorStop(1, 'rgba(60,70,30,0)');
      x.fillStyle = v; x.beginPath(); x.arc(h.x, h.y, h.r, 0, Math.PI * 2); x.fill();
      x.strokeStyle = 'rgba(90,80,40,0.35)'; x.lineWidth = 1.2;
      for (const f of [0.95, 0.7, 0.45]) { x.beginPath(); x.ellipse(h.x, h.y, h.r * f, h.r * f * 0.85, 0.3, 0, Math.PI * 2); x.stroke(); }
    }
    // Fluss mit Furt
    if (g.fluss) {
      x.lineCap = 'round';
      const pfad = () => { x.beginPath(); for (let px = -20; px <= F.breite + 20; px += 10) { const py = flussY(g, px); if (px === -20) x.moveTo(px, py); else x.lineTo(px, py); } };
      pfad(); x.strokeStyle = '#5d6f4a'; x.lineWidth = 56; x.stroke();
      pfad(); x.strokeStyle = '#4f7f95'; x.lineWidth = 44; x.stroke();
      pfad(); x.strokeStyle = 'rgba(200,225,235,0.35)'; x.lineWidth = 2; x.setLineDash([14, 22]); x.stroke(); x.setLineDash([]);
      const f = g.fluss;
      for (let i = 0; i < 40; i++) {
        const sx = f.furtX + (zf() - 0.5) * f.furtBreite, sy = flussY(g, sx) + (zf() - 0.5) * 36;
        x.fillStyle = zf() < 0.5 ? '#b9ad8c' : '#9c916f';
        x.beginPath(); x.ellipse(sx, sy, 4 + zf() * 6, 3 + zf() * 4, zf() * 3, 0, Math.PI * 2); x.fill();
      }
    }
    // Strand und Wasser unten, mit unseren Schiffen
    const sz = F.schiffsZone;
    x.fillStyle = '#d8c79a'; x.fillRect(0, F.hoehe - sz, F.breite, sz);
    x.fillStyle = '#5f8ea0'; x.fillRect(0, F.hoehe - sz * 0.45, F.breite, sz * 0.45);
    x.strokeStyle = 'rgba(255,255,255,0.5)'; x.lineWidth = 2;
    x.beginPath(); for (let px = 0; px <= F.breite; px += 20) x.lineTo(px, F.hoehe - sz * 0.45 + Math.sin(px / 30) * 3); x.stroke();
    for (const sx of [F.breite * 0.3, F.breite * 0.7]) this.langschiff(x, sx, F.hoehe - sz * 0.42);
    // Wald: viele Baumkronen mit Schatten
    for (const w of g.wald) {
      const n = Math.round(w.r * w.r / 140);
      const baeume: [number, number, number][] = [];
      for (let i = 0; i < n; i++) {
        const a = zf() * Math.PI * 2, d = Math.sqrt(zf()) * w.r;
        baeume.push([w.x + Math.cos(a) * d, w.y + Math.sin(a) * d * 0.9, 7 + zf() * 7]);
      }
      baeume.sort((p, q) => p[1] - q[1]);
      for (const [bx, by, br] of baeume) { x.fillStyle = 'rgba(20,30,10,0.35)'; x.beginPath(); x.arc(bx + 3, by + 4, br, 0, Math.PI * 2); x.fill(); }
      for (const [bx, by, br] of baeume) {
        const v = x.createRadialGradient(bx - br * 0.35, by - br * 0.35, 1, bx, by, br);
        const dunkel = zf() < 0.4;
        v.addColorStop(0, dunkel ? '#5f7d3c' : '#7c9a48'); v.addColorStop(1, dunkel ? '#2f4a22' : '#3f5f2a');
        x.fillStyle = v; x.beginPath(); x.arc(bx, by, br, 0, Math.PI * 2); x.fill();
      }
    }
    // Mauer mit Tor, drinnen Gebäude
    if (g.mauer) {
      const m = g.mauer;
      x.fillStyle = 'rgba(160,140,100,0.35)'; x.beginPath(); x.arc(m.x, m.y, m.r, 0, Math.PI * 2); x.fill();
      const haeuser = Math.round(m.r / 18);
      for (let i = 0; i < haeuser; i++) {
        const a = zf() * Math.PI * 2, d = zf() * m.r * 0.6;
        this.hausVonOben(x, m.x + Math.cos(a) * d, m.y + Math.sin(a) * d, 18 + zf() * 14, 12 + zf() * 8, zf() * 3);
      }
      x.lineCap = 'butt';
      x.strokeStyle = '#6f6656'; x.lineWidth = 12;
      x.beginPath(); x.arc(m.x, m.y, m.r, m.tor + 0.35, m.tor - 0.35 + Math.PI * 2); x.stroke();
      x.strokeStyle = '#a89d86'; x.lineWidth = 8;
      x.beginPath(); x.arc(m.x, m.y, m.r, m.tor + 0.35, m.tor - 0.35 + Math.PI * 2); x.stroke();
      x.strokeStyle = 'rgba(70,60,45,0.6)'; x.lineWidth = 1;
      for (let a = m.tor + 0.4; a < m.tor - 0.35 + Math.PI * 2; a += 0.09) {
        x.beginPath(); x.moveTo(m.x + Math.cos(a) * (m.r - 4), m.y + Math.sin(a) * (m.r - 4)); x.lineTo(m.x + Math.cos(a) * (m.r + 4), m.y + Math.sin(a) * (m.r + 4)); x.stroke();
      }
    }
    // weicher Rand
    const v = x.createRadialGradient(F.breite / 2, F.hoehe / 2, F.hoehe * 0.35, F.breite / 2, F.hoehe / 2, F.hoehe * 0.75);
    v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(30,25,10,0.35)');
    x.fillStyle = v; x.fillRect(0, 0, F.breite, F.hoehe);
    return c;
  }

  private hausVonOben(x: CanvasRenderingContext2D, hx: number, hy: number, b: number, h: number, w: number): void {
    x.save(); x.translate(hx, hy); x.rotate(w);
    x.fillStyle = 'rgba(30,20,10,0.35)'; x.fillRect(-b / 2 + 3, -h / 2 + 3, b, h);
    x.fillStyle = '#8a6a43'; x.fillRect(-b / 2, -h / 2, b / 2, h);
    x.fillStyle = '#a7845a'; x.fillRect(0, -h / 2, b / 2, h);
    x.strokeStyle = '#4f3a22'; x.lineWidth = 1; x.strokeRect(-b / 2, -h / 2, b, h);
    x.beginPath(); x.moveTo(0, -h / 2); x.lineTo(0, h / 2); x.stroke();
    x.restore();
  }

  private langschiff(x: CanvasRenderingContext2D, sx: number, sy: number): void {
    x.save(); x.translate(sx, sy);
    x.fillStyle = 'rgba(20,30,40,0.3)'; x.beginPath(); x.ellipse(4, 6, 70, 12, 0, 0, Math.PI * 2); x.fill();
    x.fillStyle = '#5b3a1e'; x.strokeStyle = '#2f1d0e'; x.lineWidth = 1.5;
    x.beginPath(); x.moveTo(-72, 0); x.quadraticCurveTo(0, -20, 72, 0); x.quadraticCurveTo(0, 20, -72, 0); x.fill(); x.stroke();
    x.fillStyle = '#7a5330'; x.beginPath(); x.ellipse(0, 0, 58, 9, 0, 0, Math.PI * 2); x.fill();
    const schilde = ['#b3261e', '#e0b33a', '#efe4c8', '#2f5d50'];
    for (let i = 0; i < 9; i++) for (const seite of [-1, 1]) {
      x.fillStyle = schilde[(i + (seite > 0 ? 1 : 0)) % 4];
      x.beginPath(); x.arc(-48 + i * 12, seite * 10, 4, 0, Math.PI * 2); x.fill(); x.stroke();
    }
    x.fillStyle = '#3b2412'; x.fillRect(-2, -14, 4, 28);
    x.restore();
  }

  private zeichnen(): void {
    const { ctx } = this;
    const dpr = window.devicePixelRatio || 1;
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#2b2116'; ctx.fillRect(0, 0, w, h);
    const { m, ox, oy } = this.mass();
    ctx.save();
    ctx.translate(ox, oy); ctx.scale(m, m);
    ctx.drawImage(this.grund, 0, 0, F.breite, F.hoehe);
    this.befehleZeichnen();
    this.pfeileZeichnen();
    const reihen = [...this.s.trupps].filter((tr) => tr.zustand !== 'tot' && tr.zustand !== 'gerettet').sort((a, b) => a.y - b.y);
    for (const tr of reihen) this.truppZeichnen(tr, m);
    ctx.restore();
    const stand = this.huelle.querySelector('#s-stand')!;
    const min = Math.floor(this.s.zeit / 60), sek = Math.floor(this.s.zeit % 60);
    stand.textContent = t('schlacht.stand', { wir: staerke(this.s, 'wir'), feind: staerke(this.s, 'feind'), zeit: `${min}:${String(sek).padStart(2, '0')}` }) + (this.pause ? ' · ' + t('schlacht.pausiert') : '');
  }

  private befehleZeichnen(): void {
    const { ctx } = this;
    for (const tr of this.s.trupps) {
      if (tr.seite !== 'wir' || tr.zustand !== 'kaempft') continue;
      const b = tr.befehl;
      let zx: number | null = null, zy: number | null = null, farbe = 'rgba(255,240,200,0.8)';
      if (b.art === 'gehen') { zx = b.x; zy = b.y; }
      if (b.art === 'angreifen') { const z = this.s.trupps.find((o) => o.id === b.ziel); if (z) { zx = z.x; zy = z.y; farbe = 'rgba(200,40,30,0.85)'; } }
      if (b.art === 'rueckzug') { zx = tr.x; zy = F.hoehe - 30; }
      if (zx === null || zy === null) continue;
      ctx.strokeStyle = farbe; ctx.lineWidth = tr.id === this.gewaehlt ? 3 : 1.8; ctx.setLineDash([8, 7]);
      ctx.beginPath(); ctx.moveTo(tr.x, tr.y); ctx.lineTo(zx, zy); ctx.stroke(); ctx.setLineDash([]);
      if (b.art === 'gehen') { ctx.beginPath(); ctx.arc(zx, zy, 6, 0, Math.PI * 2); ctx.stroke(); }
    }
  }

  /** Pfeile fliegen von Schützen zu ihrem Ziel (nur zur Anschauung). */
  private pfeileZeichnen(): void {
    const { ctx } = this;
    ctx.strokeStyle = 'rgba(40,30,20,0.85)'; ctx.lineWidth = 1.4;
    for (const tr of this.s.trupps) {
      const w = werte.arten[tr.art] as { reichweite?: number };
      if (!w.reichweite || tr.zustand !== 'kaempft') continue;
      let ziel: Trupp | null = null, bd = w.reichweite;
      for (const o of this.s.trupps) {
        if (o.seite === tr.seite || o.zustand !== 'kaempft') continue;
        const d = Math.hypot(o.x - tr.x, o.y - tr.y);
        if (d < radius(o) + radius(tr) + 6) { ziel = null; bd = -1; break; }
        if (d < bd) { bd = d; ziel = o; }
      }
      if (!ziel) continue;
      for (let i = 0; i < 4; i++) {
        const p = (this.animation * 1.3 + i / 4 + tr.id * 0.37) % 1;
        const x = tr.x + (ziel.x - tr.x) * p + (i - 1.5) * 6, y = tr.y + (ziel.y - tr.y) * p - Math.sin(p * Math.PI) * 30;
        const dx = (ziel.x - tr.x) / bd * 7, dy = (ziel.y - tr.y) / bd * 7;
        ctx.beginPath(); ctx.moveTo(x - dx, y - dy); ctx.lineTo(x, y); ctx.stroke();
      }
    }
  }

  private truppZeichnen(tr: Trupp, m: number): void {
    const { ctx } = this;
    const farbe = FARBEN[tr.seite];
    const flieht = tr.zustand === 'flieht';
    const zf = zufallFolge(tr.id * 97);
    // Farbiger Boden unter dem Trupp, damit man die Seiten sofort erkennt
    ctx.fillStyle = tr.seite === 'wir' ? 'rgba(179,38,30,0.22)' : 'rgba(43,76,126,0.25)';
    ctx.beginPath(); ctx.ellipse(tr.x, tr.y, radius(tr) + 3, (radius(tr) + 3) * 0.8, 0, 0, Math.PI * 2); ctx.fill();
    // Auswahlring
    if (tr.id === this.gewaehlt && !flieht) {
      ctx.strokeStyle = '#ffd24a'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(tr.x, tr.y, radius(tr) + 8, (radius(tr) + 8) * 0.8, 0, 0, Math.PI * 2); ctx.stroke();
    }
    // Spielfiguren: eine Figur für etwa fünf Mann, in Reihen nach vorne ausgerichtet
    const schildwall = tr.befehl.art === 'schildwall' && !flieht;
    const figuren = Math.max(1, Math.min(6, Math.ceil(tr.mann / 6)));
    const proReihe = Math.min(figuren, schildwall ? 5 : 3);
    const abst = (tr.art === 'reiter' ? 30 : 22) * (schildwall ? 0.85 : 1);
    const dreh = tr.richtung + Math.PI / 2;
    const cos = Math.cos(dreh), sin = Math.sin(dreh);
    const plaetze: { x: number; y: number; i: number }[] = [];
    for (let i = 0; i < figuren; i++) {
      const reihe = Math.floor(i / proReihe), spalte = i % proReihe;
      const inReihe = Math.min(proReihe, figuren - reihe * proReihe);
      let fx = (spalte - (inReihe - 1) / 2) * abst;
      let fy = (reihe - (Math.ceil(figuren / proReihe) - 1) / 2) * abst * 0.8;
      if (flieht) { fx += (zf() - 0.5) * 18; fy += (zf() - 0.5) * 18; } else { fx += (zf() - 0.5) * 2; fy += (zf() - 0.5) * 2; }
      plaetze.push({ x: tr.x + fx * cos - fy * sin, y: tr.y + fx * sin + fy * cos, i });
    }
    plaetze.sort((p, q) => p.y - q.y); // hintere zuerst
    for (const pl of plaetze) {
      const wippen = tr.befehl.art === 'halten' || flieht ? 0 : Math.abs(Math.sin(this.animation * 7 + pl.i)) * -1.2;
      this.figur(tr, pl.x, pl.y + wippen, pl.i, farbe, flieht, pl.i === 0);
    }
    // Fahne und Mut
    const r = radius(tr);
    const fx = tr.x + r * 0.7, fy = tr.y - r - 6;
    ctx.strokeStyle = '#3b2412'; ctx.lineWidth = 1.6;
    ctx.beginPath(); ctx.moveTo(fx, fy + 18); ctx.lineTo(fx, fy - 10); ctx.stroke();
    ctx.fillStyle = tr.seite === 'wir' ? '#b3261e' : '#2b4c7e';
    ctx.beginPath(); ctx.moveTo(fx, fy - 10); ctx.lineTo(fx + 16, fy - 6); ctx.lineTo(fx, fy - 1); ctx.closePath(); ctx.fill();
    const skal = Math.max(1, 1.1 / Math.max(0.5, m));
    ctx.font = `700 ${Math.round(11 * skal)}px Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.lineWidth = 3; ctx.strokeStyle = 'rgba(240,232,210,0.9)';
    const lang = tr.id === this.gewaehlt;
    const text = `${Math.round(tr.mann)}${lang ? ' ' + t('truppe.' + tr.art) : ''}${flieht ? ' · ' + t('schlacht.flieht') : tr.befehl.art === 'schildwall' ? ' · ' + t('schlacht.schildwall') : ''}`;
    ctx.strokeText(text, tr.x, tr.y + r + 14 * skal);
    ctx.fillStyle = '#2a1d12'; ctx.fillText(text, tr.x, tr.y + r + 14 * skal);
    // Mutbalken
    const bw = 40 * skal, by = tr.y + r + 18 * skal;
    ctx.fillStyle = 'rgba(30,20,10,0.6)'; ctx.fillRect(tr.x - bw / 2, by, bw, 5 * skal);
    const mut = Math.max(0, Math.min(1, tr.mut));
    ctx.fillStyle = mut > 0.6 ? '#6fae4a' : mut > 0.3 ? '#e0b33a' : '#c0392b';
    ctx.fillRect(tr.x - bw / 2, by, bw * mut, 5 * skal);
    ctx.textAlign = 'start';
  }

  /** Eine Spielfigur wie auf einer alten Karte: Sockel, dreieckiger Körper, runder Kopf, Zeichen der Truppe. */
  private figur(tr: Trupp, x: number, y: number, _i: number, farbe: typeof FARBEN.wir, flieht: boolean, anfuehrer: boolean): void {
    const { ctx } = this;
    const g = anfuehrer ? 1.75 : 1.5;
    const tinte = '#2a1a0e';
    const koerper = flieht ? '#9a8f80' : tr.art === 'bauer' ? '#8a7350' : farbe.koerper;
    const hell = '#f1e6c8';
    ctx.save(); ctx.translate(x, y); ctx.scale(g, g);
    if (flieht) ctx.rotate(0.35);
    // Schatten und Sockel
    ctx.fillStyle = 'rgba(20,15,5,0.35)';
    ctx.beginPath(); ctx.ellipse(2, 2, tr.art === 'reiter' ? 11 : 8, 3.5, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = koerper; ctx.strokeStyle = tinte; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.ellipse(0, 0, tr.art === 'reiter' ? 10 : 7, 3, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    if (tr.art === 'reiter') {
      // Pferdekopf vorne am Sockel
      ctx.beginPath(); ctx.moveTo(6, -1); ctx.quadraticCurveTo(12, -10, 9, -15); ctx.lineTo(13, -13); ctx.quadraticCurveTo(15, -6, 10, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
    }
    // Körper: Dreieck
    ctx.beginPath(); ctx.moveTo(-6.5, -1); ctx.lineTo(6.5, -1); ctx.lineTo(0, -17); ctx.closePath(); ctx.fill(); ctx.stroke();
    // Kopf
    ctx.fillStyle = tr.art === 'bauer' ? '#d9b98a' : koerper;
    ctx.beginPath(); ctx.arc(0, -19.5, 4.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    if (!flieht && tr.art !== 'bauer') { // Helmkante
      ctx.strokeStyle = hell; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(0, -19.5, 2.6, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
    }
    if (!flieht) this.zeichen(tr.art, farbe, tinte, hell);
    ctx.restore();
  }

  /** Das Zeichen der Truppenart auf dem Körper der Figur. */
  private zeichen(art: string, farbe: typeof FARBEN.wir, tinte: string, hell: string): void {
    const { ctx } = this;
    ctx.lineWidth = 1.3; ctx.strokeStyle = hell; ctx.fillStyle = hell;
    const linie = (pts: number[]) => { ctx.beginPath(); ctx.moveTo(pts[0], pts[1]); for (let k = 2; k < pts.length; k += 2) ctx.lineTo(pts[k], pts[k + 1]); ctx.stroke(); };
    switch (art) {
      case 'schild': case 'wache': {
        ctx.fillStyle = farbe.schild[1]; ctx.strokeStyle = tinte; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(0, -6.5, 4.6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = farbe.schild[0]; ctx.beginPath(); ctx.moveTo(0, -6.5); ctx.arc(0, -6.5, 4.6, -Math.PI / 2, 0); ctx.closePath(); ctx.fill();
        ctx.beginPath(); ctx.moveTo(0, -6.5); ctx.arc(0, -6.5, 4.6, Math.PI / 2, Math.PI); ctx.closePath(); ctx.fill();
        ctx.fillStyle = '#cfc7b0'; ctx.beginPath(); ctx.arc(0, -6.5, 1.2, 0, Math.PI * 2); ctx.fill();
        break;
      }
      case 'axt':
        linie([-1, -2, 2, -12]);
        ctx.beginPath(); ctx.moveTo(1.5, -12); ctx.quadraticCurveTo(6, -12, 5.5, -7.5); ctx.lineTo(2.6, -9.5); ctx.closePath(); ctx.fill();
        break;
      case 'bogen': case 'schuetze':
        ctx.beginPath(); ctx.arc(-1.5, -7.5, 5, -Math.PI / 2.6, Math.PI / 2.6); ctx.stroke();
        ctx.lineWidth = 0.7; linie([0.4, -12, 0.4, -3]);
        break;
      case 'speer': case 'reiter':
        linie([2.5, -1, 2.5, -15]);
        ctx.beginPath(); ctx.moveTo(2.5, -18); ctx.lineTo(4.2, -14); ctx.lineTo(0.8, -14); ctx.closePath(); ctx.fill();
        break;
      case 'bauer':
        ctx.strokeStyle = tinte; linie([3, -1, 3, -13]); linie([1.5, -13, 4.5, -13]); linie([1.5, -13, 1.5, -15]); linie([4.5, -13, 4.5, -15]);
        break;
    }
  }
}
