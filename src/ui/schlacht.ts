// Zeigt eine Schlacht von oben und nimmt Befehle an. Die Regeln stecken in core/schlacht.ts.
// Alles, was hier zusätzlich passiert (Funken, Staub, Gefallene, Pfeile, Töne), ist nur Anschauung
// und ändert nichts am Ausgang.
import werte from '../data/schlacht.json';
import {
  aufstellBereich, aufstellen, befehlen, flussY, radius, type SchlachtStand, schlachtWeiter, staerke, type Trupp, ueberlebende,
} from '../core/schlacht';
import { an } from '../core/schalter';
import { t } from '../i18n/text';
import { klang, tonAn, tonSetzen } from './klang';

const F = werte.feld;
const A = werte.anzeige;

export interface SchlachtEnde { sieg: boolean; ueberlebende: number }

type Seite = 'wir' | 'feind';
const FARBEN = {
  wir: { koerper: '#7a3b1e', schild: ['#b3261e', '#e0b33a'], boden: 'rgba(179,38,30,0.24)', rand: 'rgba(150,25,18,0.75)', fahne: '#b3261e', fahne2: '#e0b33a' },
  feind: { koerper: '#3e4a5e', schild: ['#2b4c7e', '#d9d4c5'], boden: 'rgba(43,76,126,0.26)', rand: 'rgba(30,55,100,0.75)', fahne: '#2b4c7e', fahne2: '#e8e2d0' },
};
const TINTE = '#2a1a0e';
const HELL = '#f1e6c8';

type Variante = 'normal' | 'blitz' | 'flieht';

interface Teilchen {
  art: 'staub' | 'funke' | 'text';
  x: number; y: number; t: number; dauer: number;
  r?: number; text?: string; farbe?: string; dx?: number; dy?: number;
}
interface Pfeil { x0: number; y0: number; x1: number; y1: number; t: number; dauer: number; hoehe: number }

function zufallFolge(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

const lebt = (tr: Trupp) => tr.zustand === 'kaempft' || tr.zustand === 'flieht';

export class SchlachtAnsicht {
  private huelle: HTMLDivElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private grund: HTMLCanvasElement;
  private grundCtx: CanvasRenderingContext2D;
  private beobachter: ResizeObserver;
  private gewaehlt: number | null = null;
  private pause = false;
  private tempo = 1;
  private letzte = 0;
  private laeuft = true;
  private fertig = false;
  private animation = 0;
  /** Vor dem Kampf: Trupps hinstellen, die Zeit steht */
  private aufstellung: boolean;
  private quer = false;
  private bw = 1;
  private bh = 1;
  private dpr = 1;
  /** Sparmodus: wird das Gerät langsam, malen wir gröber */
  private sparen = false;
  private bildZeit = 16;
  private kamera = { x: F.breite / 2, y: F.hoehe / 2, z: 1 };
  private effekte = an('schlachtEffekte');
  // Anschauung
  private vorher = new Map<number, { mann: number; x: number; y: number; zustand: Trupp['zustand'] }>();
  private verlustRest = new Map<number, number>();
  private blitz = new Map<number, number>();
  private salve = new Map<number, number>();
  private staubUhr = new Map<number, number>();
  private kontakte = new Set<string>();
  private teilchen: Teilchen[] = [];
  private pfeile: Pfeil[] = [];
  private liegende = 0;
  private klirrUhr = 0;
  private endeUhr = 0;
  private bilder = new Map<string, HTMLCanvasElement>();
  private bildMass = 0;
  private leisteSchluessel = '';
  private ziehen: null | { id: number; x: number; y: number; bewegt: boolean; px: number; py: number } = null;
  private tasten = (e: KeyboardEvent) => this.taste(e);
  /** Trupps, die von selbst den nächsten Gegner suchen (nach „Angriff!“), bis man ihnen etwas anderes befiehlt */
  private stuermen = new Set<number>();

  constructor(
    private s: SchlachtStand,
    private titel: string,
    private onEnde: (e: SchlachtEnde) => void,
    private schnell = false,
  ) {
    this.aufstellung = an('aufstellung') && s.zeit === 0;
    this.huelle = document.createElement('div');
    this.huelle.id = 'schlacht';
    this.huelle.innerHTML = `
      <div class="s-oben">
        <b class="s-titel">${titel}</b>
        <div class="s-waage" title="${t('schlacht.waage')}"><i class="s-w-wir"></i><i class="s-w-feind"></i></div>
        <span id="s-stand"></span>
        ${an('schlachtKlang') ? `<button id="s-ton" class="s-ton" aria-label="${t('schlacht.ton')}"></button>` : ''}
      </div>
      <div class="s-rahmen"><canvas id="s-feld"></canvas><div id="s-gross" class="s-gross"></div></div>
      <div class="s-seite">
        <div id="s-leiste" class="s-leiste"></div>
        <div id="s-hinweis" class="s-hinweis"></div>
        <div class="s-befehle s-kampf">
          <button data-b="halten">${t('schlacht.halten')}</button>
          <button data-b="schildwall">${t('schlacht.schildwall')}</button>
          <button data-b="rueckzug">${t('schlacht.rueckzug')}</button>
        </div>
        <div class="s-befehle s-kampf">
          <button id="s-alle">${t('schlacht.alleAngriff')}</button>
          <button id="s-pause">${t('schlacht.pause')}</button>
          ${schnell ? '<button id="s-tempo">3×</button>' : ''}
          <button id="s-rechnen" data-rechnen>${t('schlacht.ausrechnen')}</button>
        </div>
        <div class="s-befehle s-auf">
          <button id="s-angriff" class="haupt">${t('schlacht.angriff')}</button>
          <button data-rechnen>${t('schlacht.ausrechnen')}</button>
        </div>
      </div>
      <div id="s-ende" hidden></div>`;
    document.body.appendChild(this.huelle);
    this.huelle.classList.toggle('aufstellung', this.aufstellung);
    this.canvas = this.huelle.querySelector('#s-feld')!;
    this.ctx = this.canvas.getContext('2d')!;
    this.grund = this.grundMalen();
    this.grundCtx = this.grund.getContext('2d')!;
    this.knoepfe();
    this.tonKnopf();
    this.hinweis(t(this.aufstellung ? 'schlacht.aufstellHinweis' : 'schlacht.hinweis'));
    this.beobachter = new ResizeObserver(() => this.groesse());
    this.groesse();
    this.beobachter.observe(this.canvas);
    this.canvas.addEventListener('pointerdown', (e) => this.drueck(e));
    this.canvas.addEventListener('pointermove', (e) => this.zieh(e));
    this.canvas.addEventListener('pointerup', (e) => this.los(e));
    this.canvas.addEventListener('pointercancel', () => { this.ziehen = null; });
    window.addEventListener('keydown', this.tasten);
    for (const tr of s.trupps) this.vorher.set(tr.id, { mann: tr.mann, x: tr.x, y: tr.y, zustand: tr.zustand });
    if (!this.aufstellung) this.losgehen();
    this.letzte = performance.now();
    const schleife = (jetzt: number) => {
      if (!this.laeuft) return;
      const dt = Math.min(0.25, (jetzt - this.letzte) / 1000);
      this.letzte = jetzt;
      const spiel = this.pause || this.aufstellung || this.s.ende ? 0 : dt * this.tempo;
      if (spiel > 0) { schlachtWeiter(this.s, spiel); this.weiterStuermen(); }
      this.animation += dt;
      this.bildZeit += (dt * 1000 - this.bildZeit) * 0.05;
      if (!this.sparen && this.animation > 3 && this.bildZeit > 40 && this.dpr > 1) { this.sparen = true; this.groesse(); }
      this.beobachten(spiel, dt);
      this.kameraFuehren(dt);
      this.zeichnen();
      if (this.s.ende && !this.fertig) {
        this.endeUhr += dt;
        if (this.endeUhr === dt) this.gross(t(this.s.ende.sieg ? 'schlacht.sieg' : 'schlacht.niederlage'), this.s.ende.sieg ? 'sieg' : 'niederlage');
        if (this.endeUhr > A.endePauseSekunden) this.endeZeigen();
      }
      requestAnimationFrame(schleife);
    };
    requestAnimationFrame(schleife);
  }

  // ---------- Bedienung ----------

  private knoepfe(): void {
    this.huelle.querySelectorAll<HTMLButtonElement>('[data-b]').forEach((b) => b.addEventListener('click', () => {
      if (this.gewaehlt === null) { this.hinweis(t('schlacht.erstWaehlen')); return; }
      const art = b.dataset.b as 'halten' | 'schildwall' | 'rueckzug';
      this.stuermen.delete(this.gewaehlt);
      befehlen(this.s, this.gewaehlt, { art });
      this.ton('klick');
    }));
    this.huelle.querySelector('#s-alle')!.addEventListener('click', () => {
      this.alleAngreifen();
      this.hinweis(t('schlacht.losHinweis'));
      this.ton('ruf');
    });
    const p = this.huelle.querySelector<HTMLButtonElement>('#s-pause')!;
    p.addEventListener('click', () => this.pauseUmschalten());
    this.huelle.querySelector('#s-tempo')?.addEventListener('click', (e) => {
      this.tempo = this.tempo === 1 ? 3 : 1;
      (e.target as HTMLButtonElement).classList.toggle('an', this.tempo > 1);
    });
    this.huelle.querySelectorAll('[data-rechnen]').forEach((b) => b.addEventListener('click', () => {
      this.aufstellung = false;
      this.huelle.classList.remove('aufstellung');
      schlachtWeiter(this.s, 1200, true);
      if (!this.s.ende) this.s.ende = { sieg: false };
    }));
    this.huelle.querySelector('#s-angriff')!.addEventListener('click', () => this.losgehen());
    this.huelle.querySelector('#s-leiste')!.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-id]');
      if (b) this.waehlen(Number(b.dataset.id));
    });
  }

  private tonKnopf(): void {
    const b = this.huelle.querySelector<HTMLButtonElement>('#s-ton');
    if (!b) return;
    const zeigen = () => { b.textContent = tonAn() ? '♪ ' + t('schlacht.tonAn') : '♪ ' + t('schlacht.tonAus'); b.classList.toggle('aus', !tonAn()); };
    zeigen();
    b.addEventListener('click', () => { tonSetzen(!tonAn()); zeigen(); this.ton('klick'); });
  }

  private ton(name: Parameters<typeof klang>[0], laut = 1): void {
    if (an('schlachtKlang')) klang(name, laut);
  }

  /** Alle eigenen Trupps stürmen auf den nächsten Gegner los und suchen sich danach selbst den nächsten. */
  private alleAngreifen(): void {
    for (const tr of this.s.trupps) {
      if (tr.seite !== 'wir' || tr.zustand !== 'kaempft') continue;
      this.stuermen.add(tr.id);
      const ziel = this.naechsterFeind(tr);
      if (ziel) befehlen(this.s, tr.id, { art: 'angreifen', ziel: ziel.id });
    }
  }

  /** Wer stürmt und keinen Gegner mehr hat, nimmt sich den nächsten vor. */
  private weiterStuermen(): void {
    for (const tr of this.s.trupps) {
      if (!this.stuermen.has(tr.id) || tr.zustand !== 'kaempft' || tr.befehl.art !== 'halten') continue;
      const ziel = this.naechsterFeind(tr);
      if (ziel) befehlen(this.s, tr.id, { art: 'angreifen', ziel: ziel.id });
    }
  }

  /** Aufstellung vorbei: die Zeit läuft, das Horn ruft, alle stürmen los. */
  private losgehen(): void {
    this.aufstellung = false;
    this.huelle.classList.remove('aufstellung');
    this.alleAngreifen();
    this.hinweis(t('schlacht.losHinweis'));
    this.gross(t('schlacht.angriff'), 'angriff');
    this.ton('horn');
  }

  private pauseUmschalten(): void {
    if (this.aufstellung || this.s.ende) return;
    this.pause = !this.pause;
    const p = this.huelle.querySelector<HTMLButtonElement>('#s-pause')!;
    p.textContent = this.pause ? t('schlacht.weiter') : t('schlacht.pause');
    p.classList.toggle('an', this.pause);
  }

  private taste(e: KeyboardEvent): void {
    if (this.fertig) return;
    if (e.key === ' ') { e.preventDefault(); if (this.aufstellung) this.losgehen(); else this.pauseUmschalten(); return; }
    const n = Number(e.key);
    if (n >= 1 && n <= 9) {
      const eigene = this.s.trupps.filter((x) => x.seite === 'wir');
      if (eigene[n - 1]) this.waehlen(eigene[n - 1].id);
    }
  }

  private waehlen(id: number): void {
    const tr = this.s.trupps.find((x) => x.id === id);
    if (!tr || tr.zustand !== 'kaempft') return;
    this.gewaehlt = id;
    this.ton('klick');
    this.hinweis(t(this.aufstellung ? 'schlacht.aufstellGewaehlt' : 'schlacht.gewaehlt', { art: t('truppe.' + tr.art), mann: Math.round(tr.mann) }));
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

  /** Großer Schriftzug mitten über dem Feld */
  private gross(text: string, art: string): void {
    const g = this.huelle.querySelector<HTMLDivElement>('#s-gross')!;
    g.textContent = text;
    g.className = 's-gross ' + art;
    void g.offsetWidth; // Animation neu starten
    g.classList.add('zeigen');
  }

  private groesse(): void {
    this.bw = this.canvas.clientWidth; this.bh = this.canvas.clientHeight;
    // Schärfe begrenzen, damit schwache Handys flüssig bleiben
    this.dpr = this.sparen ? 1 : Math.max(1, Math.min(2, window.devicePixelRatio || 1, Math.sqrt(A.hoechstPixel / Math.max(1, this.bw * this.bh))));
    this.canvas.width = Math.round(this.bw * this.dpr);
    this.canvas.height = Math.round(this.bh * this.dpr);
  }

  /** Feld in Bildschirmpunkten: Maßstab und Verschiebung */
  private mass(): { m: number; ox: number; oy: number } {
    const w = this.bw, h = this.bh;
    // Breiter Bildschirm: das Feld liegt quer, wir links, der Gegner rechts
    this.quer = w > h * 1.1;
    const fb = this.quer ? F.hoehe : F.breite, fh = this.quer ? F.breite : F.hoehe;
    const m0 = Math.min(w / fb, h / fh);
    const k = this.kamera, m = m0 * k.z;
    // Bildmitte zeigt auf die Kamera; der Feldrand bleibt aber im Bild
    const sx = this.quer ? F.hoehe - k.y : k.x, sy = this.quer ? k.x : k.y;
    const lage = (mitte: number, platz: number, laenge: number) => laenge <= platz
      ? (platz - laenge) / 2 : Math.max(platz - laenge, Math.min(0, platz / 2 - mitte * m));
    return { m, ox: lage(sx, w, fb * m), oy: lage(sy, h, fh * m) };
  }

  /** Die Kamera rückt sanft näher an das Geschehen (nur Anschauung). */
  private kameraFuehren(dt: number): void {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    if (!this.aufstellung && an('schlachtKamera')) {
      for (const tr of this.s.trupps) {
        if (!lebt(tr)) continue;
        const r = radius(tr) + A.kameraRand;
        x0 = Math.min(x0, tr.x - r); x1 = Math.max(x1, tr.x + r);
        y0 = Math.min(y0, tr.y - r); y1 = Math.max(y1, tr.y + r);
      }
    }
    let ziel = { x: F.breite / 2, y: F.hoehe / 2, z: 1 };
    if (x1 > x0) {
      const w = this.bw || 1, h = this.bh || 1;
      const quer = w > h * 1.1;
      const fb = quer ? F.hoehe : F.breite, fh = quer ? F.breite : F.hoehe;
      const bb = quer ? y1 - y0 : x1 - x0, bh = quer ? x1 - x0 : y1 - y0;
      const z = Math.max(1, Math.min(A.kameraHoechst, Math.min(fb / bb, fh / bh)));
      ziel = { x: (x0 + x1) / 2, y: (y0 + y1) / 2, z };
    }
    const k = this.kamera, f = 1 - Math.exp(-dt * 1.6);
    k.x += (ziel.x - k.x) * f; k.y += (ziel.y - k.y) * f; k.z += (ziel.z - k.z) * f;
  }

  private feldPunkt(e: PointerEvent): { x: number; y: number; m: number } {
    const { m, ox, oy } = this.mass();
    const sx = (e.offsetX - ox) / m, sy = (e.offsetY - oy) / m;
    return this.quer ? { x: sy, y: F.hoehe - sx, m } : { x: sx, y: sy, m };
  }

  /** Richtung "auf dem Bildschirm nach oben", in Feldmaß */
  private hoch(): [number, number] { return this.quer ? [-1, 0] : [0, -1]; }
  /** Höhe auf dem Bildschirm (für die Reihenfolge beim Malen) */
  private bildY(x: number, y: number): number { return this.quer ? x : y; }
  /** Malt etwas, das aufrecht stehen soll (Figur, Fahne, Schrift), an einer Stelle des Feldes */
  private aufrecht(x: number, y: number, malen: () => void): void {
    const { ctx } = this;
    ctx.save(); ctx.translate(x, y);
    if (this.quer) ctx.rotate(-Math.PI / 2);
    malen();
    ctx.restore();
  }

  private unter(seite: Seite, x: number, y: number, m: number): Trupp | undefined {
    return this.s.trupps
      .filter((tr) => tr.seite === seite && tr.zustand === 'kaempft')
      .map((tr) => ({ tr, d: Math.hypot(tr.x - x, tr.y - y) }))
      .filter(({ tr, d }) => d < radius(tr) + Math.max(12, 20 / m))
      .sort((a, b) => a.d - b.d)[0]?.tr;
  }

  private drueck(e: PointerEvent): void {
    if (this.s.ende) return;
    const { x, y, m } = this.feldPunkt(e);
    const eigener = this.unter('wir', x, y, m);
    if (eigener) {
      this.waehlen(eigener.id);
      this.ziehen = { id: eigener.id, x, y, bewegt: false, px: e.offsetX, py: e.offsetY };
      this.canvas.setPointerCapture(e.pointerId);
      return;
    }
    if (this.gewaehlt === null) { this.hinweis(t(this.aufstellung ? 'schlacht.aufstellHinweis' : 'schlacht.erstWaehlen')); return; }
    this.zielSetzen(x, y, m);
  }

  private zieh(e: PointerEvent): void {
    const z = this.ziehen;
    if (!z) return;
    const p = this.feldPunkt(e);
    if (Math.hypot(e.offsetX - z.px, e.offsetY - z.py) > 10) z.bewegt = true;
    z.x = p.x; z.y = p.y;
    if (this.aufstellung && z.bewegt) aufstellen(this.s, z.id, p.x, p.y);
  }

  private los(e: PointerEvent): void {
    const z = this.ziehen;
    this.ziehen = null;
    if (!z || !z.bewegt || this.aufstellung) return;
    // Gezogen: Trupp losschicken, dorthin wo der Finger losgelassen hat
    const p = this.feldPunkt(e);
    this.zielSetzen(p.x, p.y, p.m);
  }

  private zielSetzen(x: number, y: number, m: number): void {
    if (this.gewaehlt === null) return;
    if (this.aufstellung) { aufstellen(this.s, this.gewaehlt, x, y); return; }
    const feind = this.unter('feind', x, y, m);
    this.stuermen.delete(this.gewaehlt);
    if (feind) befehlen(this.s, this.gewaehlt, { art: 'angreifen', ziel: feind.id });
    else befehlen(this.s, this.gewaehlt, { art: 'gehen', x: Math.max(10, Math.min(F.breite - 10, x)), y: Math.max(10, Math.min(F.hoehe - 10, y)) });
    this.hinweis(t('schlacht.befehlHinweis'));
    this.ton('klick');
  }

  // ---------- Ende ----------

  private endeZeigen(): void {
    this.fertig = true;
    const sieg = this.s.ende!.sieg;
    const leben = ueberlebende(this.s);
    const zahlen = (seite: Seite) => {
      const l = this.s.trupps.filter((x) => x.seite === seite);
      const start = Math.round(l.reduce((a, x) => a + x.start, 0));
      const steht = Math.round(l.filter((x) => x.zustand === 'kaempft').reduce((a, x) => a + x.mann, 0));
      // Erst alle zusammen runden, dann passen Tafel und Satz darunter zusammen (wie ueberlebende)
      const weg = Math.max(0, Math.round(l.reduce((a, x) => a + x.mann, 0)) - steht);
      return { start, steht, weg, tot: Math.max(0, start - steht - weg) };
    };
    const w = zahlen('wir'), f = zahlen('feind');
    const min = Math.floor(this.s.zeit / 60), sek = Math.floor(this.s.zeit % 60);
    const el = this.huelle.querySelector<HTMLDivElement>('#s-ende')!;
    el.hidden = false;
    el.className = sieg ? 'sieg' : 'niederlage';
    const zeile = (name: string, z: typeof w, kl: string) =>
      `<tr class="${kl}"><th>${name}</th><td>${z.start}</td><td class="tot">${z.tot}</td><td>${z.weg}</td><td><b>${z.steht}</b></td></tr>`;
    el.innerHTML = `<div class="s-ende-karte">
      <div class="s-ende-band">${t(sieg ? 'schlacht.sieg' : 'schlacht.niederlage')}</div>
      <p class="s-ende-satz">${t(sieg ? 'schlacht.siegSatz' : 'schlacht.niederlageSatz')}</p>
      <table class="s-ende-tafel">
        <tr><th></th><th>${t('schlacht.tAnfang')}</th><th>${t('schlacht.tGefallen')}</th><th>${t('schlacht.tGeflohen')}</th><th>${t('schlacht.tUebrig')}</th></tr>
        ${zeile(t('schlacht.tWir'), w, 'wir')}
        ${zeile(t('schlacht.tFeind'), f, 'feind')}
      </table>
      <p class="s-ende-klein">${t('schlacht.ergebnis', { leben, tote: Math.max(0, w.start - leben) })} · ${t('schlacht.dauer', { zeit: `${min}:${String(sek).padStart(2, '0')}` })}</p>
      <button id="s-zurueck" class="haupt">${t('schlacht.zurKarte')}</button></div>`;
    this.ton(sieg ? 'sieg' : 'niederlage');
    el.querySelector('#s-zurueck')!.addEventListener('click', () => {
      this.laeuft = false;
      this.beobachter.disconnect();
      window.removeEventListener('keydown', this.tasten);
      this.huelle.remove();
      this.onEnde({ sieg, ueberlebende: leben });
    });
  }

  // ---------- Anschauung: was ist seit dem letzten Bild passiert? ----------

  /** Paare, die sich gerade im Nahkampf berühren (wie in den Regeln) */
  private nahkampf(): [Trupp, Trupp][] {
    const out: [Trupp, Trupp][] = [];
    for (const a of this.s.trupps) {
      if (a.seite !== 'wir' || !lebt(a)) continue;
      for (const b of this.s.trupps) {
        if (b.seite !== 'feind' || !lebt(b)) continue;
        if (Math.hypot(a.x - b.x, a.y - b.y) < radius(a) + radius(b) + 6) out.push([a, b]);
      }
    }
    return out;
  }

  private beobachten(spiel: number, dt: number): void {
    const paare = this.nahkampf();
    const neueKontakte = new Set<string>();
    const gegnerVon = new Map<number, Trupp>();
    for (const [a, b] of paare) {
      const k = a.id + '-' + b.id;
      neueKontakte.add(k);
      gegnerVon.set(a.id, b); gegnerVon.set(b.id, a);
      if (this.effekte && !this.kontakte.has(k) && spiel > 0) {
        // Zusammenstoß: Staubwolke und dumpfer Schlag
        const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2;
        for (let i = 0; i < 9; i++) this.teilchenDazu({ art: 'staub', x: mx + (Math.random() - 0.5) * 40, y: my + (Math.random() - 0.5) * 30, t: 0, dauer: 0.9 + Math.random() * 0.6, r: 8 + Math.random() * 10 });
        this.ton('treffer');
        this.ton('klirren');
      }
    }
    this.kontakte = neueKontakte;

    if (spiel > 0 && paare.length) {
      this.klirrUhr -= dt;
      if (this.klirrUhr <= 0) {
        this.klirrUhr = A.klirrenAlleSekunden * (0.6 + Math.random() * 0.8);
        this.ton('klirren', Math.min(1, 0.5 + paare.length * 0.15));
      }
    }

    for (const tr of this.s.trupps) {
      const alt = this.vorher.get(tr.id)!;
      const verlust = alt.mann - tr.mann;
      if (verlust > 1e-6) {
        // Jeder ganze Gefallene: kurzes Aufblitzen und eine liegende Figur
        const g = gegnerVon.get(tr.id);
        let rest = (this.verlustRest.get(tr.id) ?? 0) + verlust;
        let n = 0;
        while (rest >= 1 && n < 30) { if (this.effekte) this.gefallen(tr, g); rest -= 1; n++; }
        this.verlustRest.set(tr.id, rest >= 1 ? 0 : rest);
        if (n > 0) this.blitz.set(tr.id, 0.16);
        if (this.effekte && g && Math.random() < Math.min(1, spiel * 10)) this.funke(tr, g);
      }
      // Zustand gewechselt: Flucht oder vernichtet
      if (alt.zustand !== tr.zustand) {
        const farbe = tr.seite === 'wir' ? '#ffd9c8' : '#d8e4ff';
        if (tr.zustand === 'flieht') { this.textDazu(tr, t('schlacht.fliehtRuf'), farbe); this.ton(tr.seite === 'wir' ? 'flucht' : 'ruf'); }
        else if (tr.zustand === 'tot') this.textDazu(tr, t('schlacht.vernichtet'), farbe);
        else if (tr.zustand === 'kaempft' && alt.zustand === 'flieht') this.textDazu(tr, t('schlacht.gesammelt'), farbe);
        if (tr.id === this.gewaehlt && tr.zustand !== 'kaempft') this.gewaehlt = null;
      }
      // Staub hinter laufenden Trupps
      if (this.effekte && spiel > 0 && lebt(tr)) {
        const weg = Math.hypot(tr.x - alt.x, tr.y - alt.y);
        if (weg / spiel > 14 && weg < 50) {
          const uhr = (this.staubUhr.get(tr.id) ?? 0) - spiel;
          if (uhr <= 0) {
            const r = radius(tr), nx = (alt.x - tr.x) / weg, ny = (alt.y - tr.y) / weg;
            this.teilchenDazu({ art: 'staub', x: tr.x + nx * r * 0.8 + (Math.random() - 0.5) * r, y: tr.y + ny * r * 0.8 + (Math.random() - 0.5) * r * 0.6, t: 0, dauer: 0.8, r: tr.art === 'reiter' ? 9 : 5 });
            this.staubUhr.set(tr.id, tr.art === 'reiter' ? 0.06 : 0.28);
          } else this.staubUhr.set(tr.id, uhr);
        }
      }
      // Pfeilsalven
      if (spiel > 0) this.schiessen(tr, spiel);
      this.vorher.set(tr.id, { mann: tr.mann, x: tr.x, y: tr.y, zustand: tr.zustand });
    }

    for (const [id, z] of this.blitz) { if (z - dt <= 0) this.blitz.delete(id); else this.blitz.set(id, z - dt); }
    const vor = Math.max(spiel, this.s.ende ? dt : 0);
    if (vor > 0) {
      for (const p of this.teilchen) p.t += p.art === 'text' ? dt : vor;
      this.teilchen = this.teilchen.filter((p) => p.t < p.dauer);
      for (const p of this.pfeile) {
        p.t += vor;
        if (p.t >= p.dauer && this.effekte && Math.random() < 0.3 && this.liegende < A.liegendeHoechst * 2) this.steckenderPfeil(p);
      }
      this.pfeile = this.pfeile.filter((p) => p.t < p.dauer);
    } else for (const p of this.teilchen) if (p.art === 'text') p.t += dt;
  }

  private teilchenDazu(p: Teilchen): void {
    if (this.teilchen.length < A.teilchenHoechst) this.teilchen.push(p);
  }

  private textDazu(tr: Trupp, text: string, farbe: string): void {
    const [hx, hy] = this.hoch(), a = radius(tr) + 20;
    this.teilchen.push({ art: 'text', x: tr.x + hx * a, y: tr.y + hy * a, t: 0, dauer: 1.8, text, farbe });
  }

  private funke(tr: Trupp, g: Trupp): void {
    const d = Math.hypot(g.x - tr.x, g.y - tr.y) || 1;
    const r = radius(tr);
    const x = tr.x + ((g.x - tr.x) / d) * r * 0.85 + (Math.random() - 0.5) * r * 0.9;
    const y = tr.y + ((g.y - tr.y) / d) * r * 0.85 + (Math.random() - 0.5) * r * 0.6;
    this.teilchenDazu({ art: 'funke', x, y, t: 0, dauer: 0.2, r: Math.random() * Math.PI });
    if (Math.random() < 0.4) this.teilchenDazu({ art: 'staub', x, y, t: 0, dauer: 0.7, r: 5 + Math.random() * 5 });
  }

  private schiessen(tr: Trupp, spiel: number): void {
    const w = werte.arten[tr.art] as { reichweite?: number };
    if (!w.reichweite || tr.zustand !== 'kaempft') return;
    const uhr = (this.salve.get(tr.id) ?? Math.random() * 0.5) - spiel;
    if (uhr > 0) { this.salve.set(tr.id, uhr); return; }
    this.salve.set(tr.id, A.salveAlleSekunden * (0.85 + Math.random() * 0.3));
    let ziel: Trupp | null = null, bd = w.reichweite;
    for (const o of this.s.trupps) {
      if (o.seite === tr.seite || o.zustand !== 'kaempft') continue;
      const d = Math.hypot(o.x - tr.x, o.y - tr.y);
      if (d < radius(o) + radius(tr) + 6) return; // im Nahkampf wird nicht geschossen
      if (d < bd) { bd = d; ziel = o; }
    }
    if (!ziel) return;
    const n = Math.max(2, Math.min(A.pfeileProSalveHoechst, Math.round(tr.mann / 3)));
    const rs = radius(tr) * 0.6, rz = radius(ziel) * 0.8;
    for (let i = 0; i < n; i++) {
      const x0 = tr.x + (Math.random() - 0.5) * rs * 2, y0 = tr.y + (Math.random() - 0.5) * rs;
      const x1 = ziel.x + (Math.random() - 0.5) * rz * 2, y1 = ziel.y + (Math.random() - 0.5) * rz * 1.6;
      const d = Math.hypot(x1 - x0, y1 - y0);
      this.pfeile.push({ x0, y0, x1, y1, t: -Math.random() * 0.3, dauer: 0.45 + d / 260, hoehe: Math.min(60, 12 + d * 0.22) });
    }
    this.ton('pfeil', 0.7);
  }

  /** Ein Gefallener bleibt am Boden liegen: wird direkt ins Hintergrundbild gemalt, kostet also nichts. */
  private gefallen(tr: Trupp, g: Trupp | undefined): void {
    if (this.liegende >= A.liegendeHoechst) return;
    this.liegende++;
    const r = radius(tr);
    let x = tr.x + (Math.random() - 0.5) * r * 1.6, y = tr.y + (Math.random() - 0.5) * r * 1.2;
    if (g) {
      const d = Math.hypot(g.x - tr.x, g.y - tr.y) || 1;
      x = tr.x + ((g.x - tr.x) / d) * r * 0.7 + (Math.random() - 0.5) * r;
      y = tr.y + ((g.y - tr.y) / d) * r * 0.7 + (Math.random() - 0.5) * r * 0.8;
    }
    const x2 = this.grundCtx, Q = this.grund.width / F.breite;
    const farbe = FARBEN[tr.seite];
    x2.save();
    x2.setTransform(Q, 0, 0, Q, 0, 0);
    x2.translate(x, y);
    x2.fillStyle = 'rgba(70,28,16,0.22)';
    x2.beginPath(); x2.ellipse(1, 1, 11 + Math.random() * 4, 6 + Math.random() * 2, Math.random() * 3, 0, Math.PI * 2); x2.fill();
    x2.rotate(Math.random() * Math.PI * 2);
    x2.scale(1.35, 1.35);
    x2.globalAlpha = 0.88;
    x2.fillStyle = tr.art === 'bauer' ? '#7a6648' : farbe.koerper;
    x2.strokeStyle = TINTE; x2.lineWidth = 0.9;
    // liegender Körper (Dreieck) und Kopf
    x2.beginPath(); x2.moveTo(-6, -4); x2.lineTo(-6, 4); x2.lineTo(7, 0); x2.closePath(); x2.fill(); x2.stroke();
    x2.beginPath(); x2.arc(9.5, 0, 3.3, 0, Math.PI * 2); x2.fill(); x2.stroke();
    // fallen gelassener Schild oder Waffe
    if (tr.art === 'schild' || tr.art === 'wache' || Math.random() < 0.3) {
      x2.fillStyle = farbe.schild[Math.random() < 0.5 ? 0 : 1];
      x2.beginPath(); x2.arc(-2, 7 + Math.random() * 3, 3.6, 0, Math.PI * 2); x2.fill(); x2.stroke();
    } else {
      x2.strokeStyle = '#4a3420'; x2.lineWidth = 1.1;
      x2.beginPath(); x2.moveTo(-3, -6); x2.lineTo(6, -9); x2.stroke();
    }
    x2.restore();
  }

  private steckenderPfeil(p: Pfeil): void {
    this.liegende++;
    const x2 = this.grundCtx, Q = this.grund.width / F.breite;
    const d = Math.hypot(p.x1 - p.x0, p.y1 - p.y0) || 1;
    const nx = (p.x1 - p.x0) / d, ny = (p.y1 - p.y0) / d;
    x2.save();
    x2.setTransform(Q, 0, 0, Q, 0, 0);
    x2.strokeStyle = 'rgba(55,40,25,0.75)'; x2.lineWidth = 0.8;
    x2.beginPath(); x2.moveTo(p.x1, p.y1); x2.lineTo(p.x1 - nx * 4, p.y1 - ny * 4 - 3); x2.stroke();
    x2.fillStyle = 'rgba(235,225,200,0.8)';
    x2.fillRect(p.x1 - nx * 4 - 0.8, p.y1 - ny * 4 - 3.8, 1.6, 1.6);
    x2.restore();
  }

  // ---------- Zeichnen: Hintergrund ----------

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
    // Trampelpfade und kleine Steine
    for (let i = 0; i < 70; i++) {
      x.fillStyle = `rgba(120,105,70,${0.15 + zf() * 0.2})`;
      x.beginPath(); x.ellipse(zf() * F.breite, zf() * F.hoehe, 1.5 + zf() * 2.5, 1 + zf() * 1.5, zf() * 3, 0, Math.PI * 2); x.fill();
    }
    x.strokeStyle = 'rgba(50,70,25,0.35)'; x.lineWidth = 0.8;
    for (let i = 0; i < 2600; i++) {
      const gx = zf() * F.breite, gy = zf() * F.hoehe;
      x.beginPath(); x.moveTo(gx, gy); x.lineTo(gx + (zf() - 0.5) * 3, gy - 3 - zf() * 3); x.stroke();
    }
    // Blumen
    for (let i = 0; i < 120; i++) {
      x.fillStyle = zf() < 0.5 ? 'rgba(240,230,170,0.7)' : 'rgba(225,200,230,0.6)';
      x.beginPath(); x.arc(zf() * F.breite, zf() * F.hoehe, 0.9, 0, Math.PI * 2); x.fill();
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
      x.strokeStyle = 'rgba(30,25,15,0.35)'; x.lineWidth = 12;
      x.beginPath(); x.arc(m.x + 3, m.y + 4, m.r, m.tor + 0.35, m.tor - 0.35 + Math.PI * 2); x.stroke();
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

  // ---------- Zeichnen: jedes Bild ----------

  private zeichnen(): void {
    const { ctx } = this;
    const dpr = this.dpr;
    const w = this.bw, h = this.bh;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.fillStyle = '#2b2116'; ctx.fillRect(0, 0, w, h);
    const { m, ox, oy } = this.mass();
    this.bilderPruefen(m * dpr);
    ctx.save();
    ctx.translate(ox, oy); ctx.scale(m, m);
    if (this.quer) { ctx.translate(F.hoehe, 0); ctx.rotate(Math.PI / 2); }
    ctx.drawImage(this.grund, 0, 0, F.breite, F.hoehe);
    if (this.aufstellung) this.bereichZeichnen();
    this.befehleZeichnen();
    for (const p of this.teilchen) if (p.art === 'staub') this.staubZeichnen(p);
    const reihen = [...this.s.trupps].filter((tr) => tr.zustand !== 'tot' && tr.zustand !== 'gerettet').sort((a, b) => this.bildY(a.x, a.y) - this.bildY(b.x, b.y));
    for (const tr of reihen) this.bodenZeichnen(tr, m);
    for (const tr of reihen) this.truppZeichnen(tr);
    this.pfeileZeichnen(m);
    for (const p of this.teilchen) if (p.art === 'funke') this.funkeZeichnen(p);
    this.beschriftungen(reihen, m);
    for (const p of this.teilchen) if (p.art === 'text') this.textZeichnen(p, m);
    ctx.restore();
    this.kopfZeigen();
    this.leisteZeigen();
  }

  private kopfZeigen(): void {
    const stand = this.huelle.querySelector('#s-stand')!;
    const min = Math.floor(this.s.zeit / 60), sek = Math.floor(this.s.zeit % 60);
    const wir = staerke(this.s, 'wir'), feind = staerke(this.s, 'feind');
    const text = t('schlacht.stand', { wir, feind, zeit: `${min}:${String(sek).padStart(2, '0')}` }) + (this.pause ? ' · ' + t('schlacht.pausiert') : '');
    if (stand.textContent !== text) stand.textContent = text;
    // Waage: wer ist (gewichtet nach Kampfkraft und Mut) gerade stärker?
    const kraft = (seite: Seite) => this.s.trupps.filter((x) => x.seite === seite && x.zustand === 'kaempft')
      .reduce((a, x) => a + x.mann * (werte.arten[x.art].angriff + werte.arten[x.art].abwehr) * (0.4 + 0.6 * Math.max(0, x.mut)), 0);
    const kw = kraft('wir') * (this.s.wirStaerke ?? 1), kf = kraft('feind');
    const anteil = kw + kf > 0 ? kw / (kw + kf) : 0.5;
    this.huelle.querySelector<HTMLElement>('.s-w-wir')!.style.width = (anteil * 100).toFixed(1) + '%';
    this.huelle.querySelector<HTMLElement>('.s-w-feind')!.style.width = ((1 - anteil) * 100).toFixed(1) + '%';
    // Befehlsknöpfe zeigen, was der gewählte Trupp gerade tut
    const g = this.s.trupps.find((x) => x.id === this.gewaehlt);
    this.huelle.querySelectorAll<HTMLButtonElement>('[data-b]').forEach((b) => b.classList.toggle('an', !!g && g.befehl.art === b.dataset.b));
  }

  /** Die Leiste mit unseren Trupps: antippen wählt aus. */
  private leisteZeigen(): void {
    const eigene = this.s.trupps.filter((x) => x.seite === 'wir');
    const schluessel = eigene.map((x) => `${x.id}:${Math.round(x.mann)}:${Math.round(x.mut * 10)}:${x.zustand}:${x.befehl.art}:${x.id === this.gewaehlt}`).join('|');
    if (schluessel === this.leisteSchluessel) return;
    this.leisteSchluessel = schluessel;
    const el = this.huelle.querySelector('#s-leiste')!;
    el.innerHTML = eigene.map((x, i) => {
      const mut = Math.max(0, Math.min(1, x.mut));
      const zust = x.zustand === 'kaempft' ? (x.befehl.art === 'schildwall' ? t('schlacht.schildwall') : '') : t('schlacht.z.' + x.zustand);
      return `<button data-id="${x.id}" class="s-chip ${x.zustand}${x.id === this.gewaehlt ? ' gewaehlt' : ''}" ${x.zustand !== 'kaempft' ? 'disabled' : ''}>
        <img src="${this.symbol(x.art)}" alt=""><span class="s-chip-text"><b>${Math.round(x.mann)}</b> <span class="s-chip-art">${t('truppe.' + x.art)}</span>${zust ? `<small>${zust}</small>` : ''}</span>
        <i class="s-mut"><i style="width:${(mut * 100).toFixed(0)}%;background:${mut > 0.6 ? '#6fae4a' : mut > 0.3 ? '#e0b33a' : '#c0392b'}"></i></i><kbd>${i + 1}</kbd></button>`;
    }).join('');
  }

  private symbolCache = new Map<string, string>();
  private symbol(art: string): string {
    let u = this.symbolCache.get(art);
    if (!u) {
      const c = document.createElement('canvas');
      c.width = 64; c.height = 64;
      const x = c.getContext('2d')!;
      x.translate(32, 50); x.scale(1.9, 1.9);
      figurMalen(x, art, 'wir', 'normal');
      u = c.toDataURL();
      this.symbolCache.set(art, u);
    }
    return u;
  }

  private bereichZeichnen(): void {
    const { ctx } = this;
    const b = aufstellBereich();
    const puls = 0.5 + 0.5 * Math.sin(this.animation * 3);
    ctx.fillStyle = `rgba(255,236,170,${0.12 + puls * 0.06})`;
    ctx.fillRect(b.x0 - 20, b.y0 - 20, b.x1 - b.x0 + 40, b.y1 - b.y0 + 40);
    ctx.strokeStyle = 'rgba(255,240,190,0.85)'; ctx.lineWidth = 2.5; ctx.setLineDash([12, 8]);
    ctx.strokeRect(b.x0 - 20, b.y0 - 20, b.x1 - b.x0 + 40, b.y1 - b.y0 + 40);
    ctx.setLineDash([]);
    this.aufrecht(F.breite / 2, b.y0 - 30, () => {
      ctx.font = '700 20px Georgia, serif'; ctx.textAlign = 'center';
      ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(40,28,12,0.75)';
      ctx.strokeText(t('schlacht.aufstellFeld'), 0, 0);
      ctx.fillStyle = '#fff3cf'; ctx.fillText(t('schlacht.aufstellFeld'), 0, 0);
      ctx.textAlign = 'start';
    });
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
      const lauf = (this.animation * 30) % 15;
      ctx.strokeStyle = farbe; ctx.lineWidth = tr.id === this.gewaehlt ? 3 : 1.8; ctx.setLineDash([8, 7]); ctx.lineDashOffset = -lauf;
      ctx.beginPath(); ctx.moveTo(tr.x, tr.y); ctx.lineTo(zx, zy); ctx.stroke(); ctx.setLineDash([]); ctx.lineDashOffset = 0;
      if (b.art === 'gehen') { ctx.beginPath(); ctx.arc(zx, zy, 6, 0, Math.PI * 2); ctx.stroke(); }
    }
    // Finger zieht gerade einen Befehl
    const z = this.ziehen;
    if (z && z.bewegt && !this.aufstellung) {
      const tr = this.s.trupps.find((x) => x.id === z.id);
      if (tr) {
        ctx.strokeStyle = 'rgba(255,215,80,0.95)'; ctx.lineWidth = 3; ctx.setLineDash([10, 6]);
        ctx.beginPath(); ctx.moveTo(tr.x, tr.y); ctx.lineTo(z.x, z.y); ctx.stroke(); ctx.setLineDash([]);
        ctx.beginPath(); ctx.arc(z.x, z.y, 10, 0, Math.PI * 2); ctx.stroke();
      }
    }
  }

  private staubZeichnen(p: Teilchen): void {
    const { ctx } = this;
    const k = p.t / p.dauer;
    ctx.fillStyle = `rgba(214,198,150,${(0.45 * (1 - k)).toFixed(3)})`;
    const [hx, hy] = this.hoch();
    ctx.beginPath(); ctx.arc(p.x + hx * k * 6, p.y + hy * k * 6, (p.r ?? 6) * (0.6 + k * 1.2), 0, Math.PI * 2); ctx.fill();
  }

  private funkeZeichnen(p: Teilchen): void {
    const { ctx } = this;
    const k = p.t / p.dauer;
    const l = 4 + k * 8;
    ctx.strokeStyle = `rgba(255,245,200,${(1 - k).toFixed(3)})`; ctx.lineWidth = 1.6;
    ctx.beginPath();
    for (let i = 0; i < 5; i++) {
      const a = (p.r ?? 0) + i * 1.257;
      ctx.moveTo(p.x + Math.cos(a) * 2, p.y + Math.sin(a) * 2);
      ctx.lineTo(p.x + Math.cos(a) * l, p.y + Math.sin(a) * l);
    }
    ctx.stroke();
    ctx.fillStyle = `rgba(255,255,235,${(0.9 * (1 - k)).toFixed(3)})`;
    ctx.beginPath(); ctx.arc(p.x, p.y, 3 * (1 - k) + 1, 0, Math.PI * 2); ctx.fill();
  }

  private textZeichnen(p: Teilchen, m: number): void {
    const { ctx } = this;
    const k = p.t / p.dauer;
    const skal = Math.max(1, 1.1 / Math.max(0.5, m));
    ctx.globalAlpha = k < 0.75 ? 1 : (1 - k) * 4;
    ctx.font = `700 ${Math.round(15 * skal)}px Georgia, serif`; ctx.textAlign = 'center';
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(30,20,10,0.85)';
    this.aufrecht(p.x, p.y, () => {
      ctx.strokeText(p.text!, 0, -k * 30);
      ctx.fillStyle = p.farbe ?? '#fff'; ctx.fillText(p.text!, 0, -k * 30);
    });
    ctx.globalAlpha = 1; ctx.textAlign = 'start';
  }

  /** Pfeile fliegen im Bogen; ihr Schatten huscht über den Boden. */
  private pfeileZeichnen(m: number): void {
    const { ctx } = this;
    if (!this.pfeile.length) return;
    const sk = Math.max(1, 0.85 / m); // auf kleinen Bildschirmen etwas größer
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(20,15,5,0.22)'; ctx.lineWidth = 1.2;
    ctx.beginPath();
    for (const p of this.pfeile) {
      if (p.t < 0) continue;
      const k = p.t / p.dauer, x = p.x0 + (p.x1 - p.x0) * k, y = p.y0 + (p.y1 - p.y0) * k;
      const d = Math.hypot(p.x1 - p.x0, p.y1 - p.y0) || 1;
      ctx.moveTo(x - ((p.x1 - p.x0) / d) * 7, y - ((p.y1 - p.y0) / d) * 7); ctx.lineTo(x, y);
    }
    ctx.stroke();
    for (const p of this.pfeile) {
      if (p.t < 0) continue;
      const k = p.t / p.dauer;
      const z = Math.sin(k * Math.PI) * p.hoehe;
      const [ux, uy] = this.hoch();
      const x = p.x0 + (p.x1 - p.x0) * k + ux * z, y = p.y0 + (p.y1 - p.y0) * k + uy * z;
      const steig = Math.cos(k * Math.PI) * Math.PI * p.hoehe;
      let vx = (p.x1 - p.x0) + ux * steig, vy = (p.y1 - p.y0) + uy * steig;
      const v = Math.hypot(vx, vy) || 1; vx /= v; vy /= v;
      const L = 11 * sk;
      ctx.strokeStyle = '#3a2814'; ctx.lineWidth = 1.4 * sk;
      ctx.beginPath(); ctx.moveTo(x - vx * L, y - vy * L); ctx.lineTo(x, y); ctx.stroke();
      // Federn hinten
      ctx.strokeStyle = '#efe6cf'; ctx.lineWidth = 1.2 * sk;
      const hx = x - vx * L, hy = y - vy * L;
      ctx.beginPath();
      ctx.moveTo(hx, hy); ctx.lineTo(hx - (vx * 2.5 + vy * 2) * sk, hy - (vy * 2.5 - vx * 2) * sk);
      ctx.moveTo(hx, hy); ctx.lineTo(hx - (vx * 2.5 - vy * 2) * sk, hy - (vy * 2.5 + vx * 2) * sk);
      ctx.stroke();
      // Spitze
      ctx.fillStyle = '#9aa0a6';
      ctx.beginPath(); ctx.moveTo(x + vx * 3 * sk, y + vy * 3 * sk); ctx.lineTo(x - vy * 1.7 * sk, y + vx * 1.7 * sk); ctx.lineTo(x + vy * 1.7 * sk, y - vx * 1.7 * sk); ctx.closePath(); ctx.fill();
    }
    ctx.lineCap = 'butt';
  }

  private bodenZeichnen(tr: Trupp, m: number): void {
    const { ctx } = this;
    const farbe = FARBEN[tr.seite];
    const flieht = tr.zustand === 'flieht';
    const r = radius(tr) + 3;
    ctx.fillStyle = farbe.boden;
    ctx.beginPath(); ctx.ellipse(tr.x, tr.y, r, r * 0.8, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = farbe.rand; ctx.lineWidth = 1.2 / Math.max(0.6, m);
    ctx.stroke();
    if (flieht) {
      const puls = 0.5 + 0.5 * Math.sin(this.animation * 8);
      ctx.strokeStyle = `rgba(255,255,255,${0.35 + puls * 0.5})`; ctx.lineWidth = 2.5; ctx.setLineDash([5, 5]);
      ctx.beginPath(); ctx.ellipse(tr.x, tr.y, r + 5, (r + 5) * 0.8, 0, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    }
    if (tr.id === this.gewaehlt && !flieht) {
      const puls = Math.sin(this.animation * 5) * 2;
      ctx.strokeStyle = '#ffd24a'; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.ellipse(tr.x, tr.y, r + 6 + puls, (r + 6 + puls) * 0.8, 0, 0, Math.PI * 2); ctx.stroke();
    }
  }

  /** Bilder der Figuren werden einmal je Größe vorgemalt, danach nur noch hingestempelt (schnell auf dem Handy). */
  private bilderPruefen(pixelProEinheit: number): void {
    if (Math.abs(pixelProEinheit - this.bildMass) / pixelProEinheit < 0.08) return;
    this.bildMass = pixelProEinheit;
    this.bilder.clear();
  }

  private bild(art: string, seite: Seite, v: Variante): HTMLCanvasElement {
    const k = `${art}|${seite}|${v}`;
    let c = this.bilder.get(k);
    if (!c) {
      const s = this.bildMass * FIGUR_GROSS;
      c = document.createElement('canvas');
      c.width = Math.ceil(BILD_B * s); c.height = Math.ceil(BILD_H * s);
      const x = c.getContext('2d')!;
      x.scale(s, s); x.translate(BILD_B / 2, BILD_OBEN);
      figurMalen(x, art, seite, v);
      this.bilder.set(k, c);
    }
    return c;
  }

  private truppZeichnen(tr: Trupp): void {
    const { ctx } = this;
    const flieht = tr.zustand === 'flieht';
    const zf = zufallFolge(tr.id * 97);
    const schildwall = tr.befehl.art === 'schildwall' && !flieht;
    const figuren = Math.max(1, Math.min(A.hoechstFiguren, Math.ceil(tr.mann / A.mannProFigur)));
    const proReihe = Math.min(figuren, schildwall ? Math.max(4, Math.ceil(figuren / 2)) : figuren <= 4 ? 2 : 3);
    const abst = (tr.art === 'reiter' ? 20 : 14) * (schildwall ? 0.75 : 1);
    const dreh = tr.richtung + Math.PI / 2;
    const cos = Math.cos(dreh), sin = Math.sin(dreh);
    const reihen = Math.ceil(figuren / proReihe);
    // Gegner, mit dem wir gerade ringen (für das Vorstoßen der vorderen Reihe)
    const nah = this.nahGegner(tr);
    const blitz = this.blitz.has(tr.id);
    const plaetze: { x: number; y: number; i: number; vorn: boolean }[] = [];
    for (let i = 0; i < figuren; i++) {
      const reihe = Math.floor(i / proReihe), spalte = i % proReihe;
      const inReihe = Math.min(proReihe, figuren - reihe * proReihe);
      let fx = (spalte - (inReihe - 1) / 2) * abst;
      let fy = (reihe - (reihen - 1) / 2) * abst * 0.8;
      if (flieht) {
        fx += (zf() - 0.5) * 26 + Math.sin(this.animation * 9 + i) * 2;
        fy += (zf() - 0.5) * 26;
      } else { fx += (zf() - 0.5) * 2.5; fy += (zf() - 0.5) * 2.5; }
      let x = tr.x + fx * cos - fy * sin, y = tr.y + fx * sin + fy * cos;
      if (nah && reihe === 0 && !flieht) {
        const d = Math.hypot(nah.x - tr.x, nah.y - tr.y) || 1;
        const stoss = Math.max(0, Math.sin(this.animation * 9 + i * 2.1)) * 3.5;
        x += ((nah.x - tr.x) / d) * stoss; y += ((nah.y - tr.y) / d) * stoss;
      }
      plaetze.push({ x, y, i, vorn: reihe === 0 });
    }
    // Schildwall: Schilde dicht an dicht vor der vordersten Reihe
    const [ux, uy] = this.hoch();
    const vorneOben = Math.cos(tr.richtung) * ux + Math.sin(tr.richtung) * uy > 0;
    if (schildwall && vorneOben) this.schildReihe(tr, plaetze, abst);
    plaetze.sort((p, q) => this.bildY(p.x, p.y) - this.bildY(q.x, q.y)); // hintere zuerst
    const laeuft = tr.befehl.art !== 'halten' || flieht;
    // schaut die Figur auf dem Bildschirm nach links?
    const spiegeln = (this.quer ? -Math.sin(tr.richtung) : Math.cos(tr.richtung)) < -0.2;
    const v: Variante = flieht ? 'flieht' : blitz ? 'blitz' : 'normal';
    const bild = this.bild(tr.art, tr.seite, v);
    for (const pl of plaetze) {
      const wippen = laeuft && !this.pause && !this.aufstellung ? Math.abs(Math.sin(this.animation * (flieht ? 14 : 8) + pl.i)) * -1.6 : 0;
      const g = pl.i === 0 ? FIGUR_GROSS : FIGUR_NORMAL;
      const b = BILD_B * g, h = BILD_H * g;
      if (spiegeln || flieht || this.quer) {
        this.aufrecht(pl.x, pl.y, () => {
          ctx.translate(0, wippen);
          if (flieht) ctx.rotate(0.3 * Math.sin(this.animation * 7 + pl.i));
          if (spiegeln) ctx.scale(-1, 1);
          ctx.drawImage(bild, -b / 2, -BILD_OBEN * g, b, h);
        });
      } else ctx.drawImage(bild, pl.x - b / 2, pl.y + wippen - BILD_OBEN * g, b, h);
    }
    if (schildwall && !vorneOben) this.schildReihe(tr, plaetze, abst);
    this.fahne(tr);
  }

  private nahGegner(tr: Trupp): Trupp | null {
    for (const o of this.s.trupps) {
      if (o.seite === tr.seite || !lebt(o)) continue;
      if (Math.hypot(o.x - tr.x, o.y - tr.y) < radius(o) + radius(tr) + 6) return o;
    }
    return null;
  }

  private schildReihe(tr: Trupp, plaetze: { x: number; y: number; vorn: boolean }[], abst: number): void {
    const { ctx } = this;
    const farbe = FARBEN[tr.seite];
    const vx = Math.cos(tr.richtung), vy = Math.sin(tr.richtung);
    const vorne = plaetze.filter((p) => p.vorn);
    // zwischen den Figuren noch je einen Schild, damit die Wand geschlossen wirkt
    const punkte: { x: number; y: number }[] = [];
    vorne.forEach((p, i) => {
      punkte.push(p);
      if (i < vorne.length - 1) punkte.push({ x: (p.x + vorne[i + 1].x) / 2, y: (p.y + vorne[i + 1].y) / 2 });
    });
    const r = Math.max(5, abst * 0.48);
    punkte.forEach((p, i) => {
      this.aufrecht(p.x + vx * 7, p.y + vy * 6, () => {
        ctx.fillStyle = farbe.schild[i % 2]; ctx.strokeStyle = TINTE; ctx.lineWidth = 1.2;
        ctx.beginPath(); ctx.ellipse(0, -7, r, r * 0.9, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
        ctx.fillStyle = '#cfc7b0'; ctx.beginPath(); ctx.arc(0, -7, r * 0.28, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      });
    });
  }

  private fahne(tr: Trupp): void {
    const { ctx } = this;
    const farbe = FARBEN[tr.seite];
    const r = radius(tr);
    const fx = r * 0.75, fy = -r - 8;
    this.aufrecht(tr.x, tr.y, () => {
    ctx.strokeStyle = '#3b2412'; ctx.lineWidth = 1.8;
    ctx.beginPath(); ctx.moveTo(fx, fy + 22); ctx.lineTo(fx, fy - 12); ctx.stroke();
    if (tr.zustand === 'flieht') { // weiße Fahne hängt schlaff
      ctx.fillStyle = '#e9e4d6';
      ctx.beginPath(); ctx.moveTo(fx, fy - 12); ctx.lineTo(fx + 6, fy - 10); ctx.lineTo(fx + 4, fy + 2); ctx.lineTo(fx, fy); ctx.closePath(); ctx.fill();
      return;
    }
    const welle = Math.sin(this.animation * 5 + tr.id) * 2.5;
    ctx.fillStyle = farbe.fahne; ctx.strokeStyle = TINTE; ctx.lineWidth = 0.8;
    ctx.beginPath(); ctx.moveTo(fx, fy - 12);
    ctx.quadraticCurveTo(fx + 9, fy - 14 + welle, fx + 19, fy - 8 + welle * 0.5);
    ctx.quadraticCurveTo(fx + 9, fy - 4 + welle, fx, fy - 1);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = farbe.fahne2;
    ctx.beginPath(); ctx.arc(fx + 7, fy - 7 + welle * 0.6, 2, 0, Math.PI * 2); ctx.fill();
    });
  }

  /** Zahl und Mutbalken unter jedem Trupp. Im Gedränge rücken die Schilder auseinander, damit nichts übereinander steht. */
  private beschriftungen(reihen: Trupp[], m: number): void {
    const { ctx } = this;
    const skal = Math.max(1, 1.1 / Math.max(0.5, m));
    ctx.font = `700 ${Math.round(12 * skal)}px Georgia, serif`;
    const hoehe = 23 * skal, luft = 2 * skal;
    const gesetzt: { h: number; v: number; b: number }[] = [];
    const liste = reihen.map((tr) => {
      const text = this.schildText(tr);
      const b = Math.max(40 * skal, ctx.measureText(text).width) + 6 * skal;
      // Lage auf dem Bildschirm: waagerecht h, senkrecht v (oben klein)
      const h = this.quer ? -tr.y : tr.x;
      const v = (this.quer ? tr.x : tr.y) + radius(tr) + 2 * skal;
      return { tr, text, b, h, v, v0: v };
    }).sort((a, b) => a.v - b.v);
    for (const l of liste) {
      for (let runde = 0; runde < 6; runde++) {
        const stoss = gesetzt.find((g) => Math.abs(g.h - l.h) < (g.b + l.b) / 2 && Math.abs(g.v - l.v) < hoehe + luft);
        if (!stoss) break;
        l.v = stoss.v + hoehe + luft;
      }
      gesetzt.push({ h: l.h, v: l.v, b: l.b });
      this.beschriftung(l.tr, l.text, skal, l.v - l.v0);
    }
  }

  private schildText(tr: Trupp): string {
    const flieht = tr.zustand === 'flieht';
    const lang = tr.id === this.gewaehlt;
    return `${Math.round(tr.mann)}${lang ? ' ' + t('truppe.' + tr.art) : ''}${flieht ? ' · ' + t('schlacht.flieht') : tr.befehl.art === 'schildwall' ? ' · ' + t('schlacht.schildwall') : ''}`;
  }

  private beschriftung(tr: Trupp, text: string, skal: number, versatz: number): void {
    const { ctx } = this;
    const flieht = tr.zustand === 'flieht';
    const r = radius(tr);
    ctx.textAlign = 'center';
    this.aufrecht(tr.x, tr.y, () => {
    const ty = r + 13 * skal + versatz;
    // weggerückt: feiner Strich zurück zum Trupp
    if (versatz > 1) {
      ctx.strokeStyle = 'rgba(30,20,10,0.45)'; ctx.lineWidth = 1.2 * skal;
      ctx.beginPath(); ctx.moveTo(0, r + 2 * skal); ctx.lineTo(0, ty - 11 * skal); ctx.stroke();
    }
    ctx.lineWidth = 3.5 * Math.min(1.4, skal); ctx.lineJoin = 'round';
    ctx.strokeStyle = flieht ? 'rgba(120,20,10,0.9)' : tr.seite === 'feind' ? 'rgba(220,228,240,0.92)' : 'rgba(240,232,210,0.92)';
    ctx.strokeText(text, 0, ty);
    ctx.fillStyle = flieht ? '#fff' : tr.seite === 'feind' ? '#1d2a40' : '#2a1d12'; ctx.fillText(text, 0, ty);
    // Mutbalken
    const bw = 40 * skal, bh = 5 * skal, by = ty + 4 * skal;
    ctx.fillStyle = 'rgba(30,20,10,0.7)'; ctx.fillRect(-bw / 2 - 1, by - 1, bw + 2, bh + 2);
    const mut = Math.max(0, Math.min(1, tr.mut));
    ctx.fillStyle = mut > 0.6 ? '#6fae4a' : mut > 0.3 ? '#e0b33a' : '#c0392b';
    ctx.fillRect(-bw / 2, by, bw * mut, bh);
    });
    ctx.textAlign = 'start';
  }
}

// ---------- Die Spielfigur ----------

/** Größe der Figuren auf dem Feld; der Anführer vorne ist etwas größer. */
const FIGUR_NORMAL = 1.3;
const FIGUR_GROSS = 1.55;
/** Vorgemaltes Bild: so breit und hoch (in Figurmaß), Fußpunkt so weit unter der Oberkante */
const BILD_B = 34, BILD_H = 34, BILD_OBEN = 27;

/** Eine Spielfigur wie auf einer alten Karte: Sockel, dreieckiger Körper, runder Kopf, Zeichen der Truppe. Fußpunkt bei 0,0. */
function figurMalen(ctx: CanvasRenderingContext2D, art: string, seite: Seite, v: Variante): void {
  const farbe = FARBEN[seite];
  const flieht = v === 'flieht';
  let koerper = flieht ? '#a39a8b' : art === 'bauer' ? '#8a7350' : farbe.koerper;
  if (v === 'blitz') koerper = '#f6e7c4';
  // Schatten und Sockel
  ctx.fillStyle = 'rgba(20,15,5,0.35)';
  ctx.beginPath(); ctx.ellipse(2, 2, art === 'reiter' ? 11 : 8, 3.5, 0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = koerper; ctx.strokeStyle = TINTE; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.ellipse(0, 0, art === 'reiter' ? 10 : 7, 3, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  if (art === 'reiter') {
    // Pferdekopf vorne am Sockel, mit Mähne
    ctx.beginPath(); ctx.moveTo(6, -1); ctx.quadraticCurveTo(12, -10, 9, -15); ctx.lineTo(13.5, -13); ctx.quadraticCurveTo(15.5, -6, 10, 0); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = TINTE; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(8.5, -6); ctx.lineTo(10, -13); ctx.stroke();
    ctx.fillStyle = TINTE; ctx.beginPath(); ctx.arc(12, -12.5, 0.8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = koerper;
  }
  // Körper: Dreieck, mit hellem Licht auf der linken Seite
  ctx.beginPath(); ctx.moveTo(-6.5, -1); ctx.lineTo(6.5, -1); ctx.lineTo(0, -17); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.fillStyle = 'rgba(255,240,210,0.18)';
  ctx.beginPath(); ctx.moveTo(-6, -1.5); ctx.lineTo(-1.5, -1.5); ctx.lineTo(-0.4, -15); ctx.closePath(); ctx.fill();
  // Kopf
  ctx.fillStyle = art === 'bauer' ? '#d9b98a' : koerper;
  ctx.strokeStyle = TINTE; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.arc(0, -19.5, 4.2, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  if (!flieht && art !== 'bauer') { // Helmkante
    ctx.strokeStyle = HELL; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(0, -19.5, 2.6, Math.PI * 1.1, Math.PI * 1.9); ctx.stroke();
  }
  if (flieht) { // erhobene leere Hände
    ctx.strokeStyle = TINTE; ctx.lineWidth = 1.2;
    ctx.beginPath(); ctx.moveTo(-3, -11); ctx.lineTo(-7, -18); ctx.moveTo(3, -11); ctx.lineTo(7, -18); ctx.stroke();
  } else zeichen(ctx, art, farbe);
}

/** Das Zeichen der Truppenart auf dem Körper der Figur. */
function zeichen(ctx: CanvasRenderingContext2D, art: string, farbe: typeof FARBEN.wir): void {
  ctx.lineWidth = 1.3; ctx.strokeStyle = HELL; ctx.fillStyle = HELL;
  const linie = (pts: number[]) => { ctx.beginPath(); ctx.moveTo(pts[0], pts[1]); for (let k = 2; k < pts.length; k += 2) ctx.lineTo(pts[k], pts[k + 1]); ctx.stroke(); };
  switch (art) {
    case 'schild': case 'wache': {
      ctx.fillStyle = farbe.schild[1]; ctx.strokeStyle = TINTE; ctx.lineWidth = 1;
      ctx.beginPath(); ctx.arc(0, -6.5, 4.8, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = farbe.schild[0]; ctx.beginPath(); ctx.moveTo(0, -6.5); ctx.arc(0, -6.5, 4.8, -Math.PI / 2, 0); ctx.closePath(); ctx.fill();
      ctx.beginPath(); ctx.moveTo(0, -6.5); ctx.arc(0, -6.5, 4.8, Math.PI / 2, Math.PI); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#cfc7b0'; ctx.beginPath(); ctx.arc(0, -6.5, 1.3, 0, Math.PI * 2); ctx.fill();
      break;
    }
    case 'axt':
      ctx.strokeStyle = '#d8c7a0'; linie([-1, -2, 2.5, -13]);
      ctx.fillStyle = '#e8e8e4'; ctx.strokeStyle = TINTE; ctx.lineWidth = 0.7;
      ctx.beginPath(); ctx.moveTo(1.8, -13); ctx.quadraticCurveTo(7.5, -13.5, 6.5, -7.5); ctx.lineTo(2.8, -10); ctx.closePath(); ctx.fill(); ctx.stroke();
      break;
    case 'bogen': case 'schuetze':
      ctx.beginPath(); ctx.arc(-1.5, -7.5, 5.2, -Math.PI / 2.6, Math.PI / 2.6); ctx.stroke();
      ctx.lineWidth = 0.7; linie([0.5, -12.3, 0.5, -2.7]);
      break;
    case 'speer': case 'reiter':
      ctx.strokeStyle = '#d8c7a0'; linie([2.5, -1, 2.5, -16]);
      ctx.fillStyle = '#e8e8e4'; ctx.strokeStyle = TINTE; ctx.lineWidth = 0.6;
      ctx.beginPath(); ctx.moveTo(2.5, -20); ctx.lineTo(4.4, -15); ctx.lineTo(0.6, -15); ctx.closePath(); ctx.fill(); ctx.stroke();
      break;
    case 'bauer':
      ctx.strokeStyle = TINTE; linie([3, -1, 3, -13]); linie([1.5, -13, 4.5, -13]); linie([1.5, -13, 1.5, -15.5]); linie([3, -13, 3, -15.5]); linie([4.5, -13, 4.5, -15.5]);
      break;
  }
}
