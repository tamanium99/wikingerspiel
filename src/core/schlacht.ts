// Die Schlacht: Trupps auf einem Feld von oben. Keine Anzeige, nur Rechnen.
// Läuft in festen Takten, damit sie bei gleichem Anfang immer gleich ausgeht.
import werte from '../data/schlacht.json';

export type Seite = 'wir' | 'feind';
export type Art = keyof typeof werte.arten;
export type Befehl =
  | { art: 'halten' }
  | { art: 'schildwall' }
  | { art: 'gehen'; x: number; y: number }
  | { art: 'angreifen'; ziel: number }
  | { art: 'rueckzug' };

export interface Trupp {
  id: number;
  seite: Seite;
  art: Art;
  x: number;
  y: number;
  /** Blickrichtung im Bogenmaß, 0 = nach rechts */
  richtung: number;
  mann: number;
  start: number;
  mut: number;
  befehl: Befehl;
  /** kaempft, flieht, gerettet (bei den Schiffen), tot */
  zustand: 'kaempft' | 'flieht' | 'gerettet' | 'tot';
  /** Sekunden seit dem letzten Treffer (für Erholung) */
  ruhe: number;
}

export interface Kreis { x: number; y: number; r: number }
export interface Gelaende {
  huegel: Kreis[];
  wald: Kreis[];
  /** Fluss quer über das Feld: Höhe und Schwung; Furt als Bereich auf der x-Achse */
  fluss: { y: number; schwung: number; furtX: number; furtBreite: number } | null;
  /** Mauer als Ring mit Tor (Winkel des Tors im Bogenmaß) */
  mauer: (Kreis & { tor: number }) | null;
}

export interface SchlachtStand {
  zeit: number;
  trupps: Trupp[];
  gelaende: Gelaende;
  /** Für Zufall bei Aufstellung und Gelände */
  seed: number;
  ende: null | { sieg: boolean };
  /** Ausrüstung unseres Volkes: Norweger schlagen härter zu */
  wirStaerke?: number;
}

const F = werte.feld;
const K = werte.kampf;
const G = werte.gelaende;

function zufallFolge(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function radius(t: Trupp): number {
  return 12 + Math.sqrt(Math.max(1, t.mann)) * 4.2;
}

// ---------- Aufstellung ----------

export interface Aufstellung {
  seed: number;
  /** Unsere Krieger, wird auf Trupps verteilt */
  krieger: number;
  /** Höchstzahl unserer Trupps (am Anfang 3) */
  hoechstensTrupps: number;
  /** Stärke des Gegners in Mann */
  feind: number;
  /** Was für ein Ort: kloster (Mauer, Bauern), stadt (Speere, Schützen), franken (dazu Reiter), dorf */
  ort: 'kloster' | 'dorf' | 'stadt' | 'franken';
  /** Gibt es dort einen Fluss? */
  fluss: boolean;
  /** Ausrüstung unseres Volkes (1 = Dänen) */
  staerke?: number;
}

/** Teilt Krieger auf Trupps auf: erst Schildträger, dann Axtkämpfer, dann Bogenschützen. */
export function unsereTrupps(krieger: number, hoechstens: number): { art: Art; mann: number }[] {
  const anzahl = Math.max(1, Math.min(hoechstens, Math.ceil(krieger / 10)));
  const folge: Art[] = anzahl === 1 ? ['axt'] : anzahl === 2 ? ['schild', 'axt'] : ['schild', 'axt', 'bogen', 'axt', 'schild', 'bogen', 'axt', 'schild'];
  const anteil: Record<Art, number> = { schild: 1.2, axt: 1.1, bogen: 0.8 } as Record<Art, number>;
  const arten = folge.slice(0, anzahl);
  const summe = arten.reduce((a, x) => a + anteil[x], 0);
  let rest = krieger;
  return arten.map((art, i) => {
    const mann = i === arten.length - 1 ? rest : Math.max(1, Math.round((krieger * anteil[art]) / summe));
    rest -= mann;
    return { art, mann };
  }).filter((x) => x.mann > 0);
}

function feindTrupps(a: Aufstellung): { art: Art; mann: number }[] {
  const mann = Math.max(3, Math.round(a.feind));
  const plan: [Art, number][] =
    a.ort === 'kloster' ? [['bauer', 0.55], ['wache', 0.45]]
    : a.ort === 'dorf' ? [['bauer', 0.7], ['schuetze', 0.3]]
    : a.ort === 'stadt' ? [['speer', 0.5], ['wache', 0.25], ['schuetze', 0.25]]
    : [['speer', 0.4], ['schuetze', 0.25], ['reiter', 0.35]];
  const out: { art: Art; mann: number }[] = [];
  for (const [art, teil] of plan) {
    let n = Math.round(mann * teil);
    // große Gruppen in mehrere Trupps teilen
    const stuecke = Math.max(1, Math.ceil(n / 30));
    for (let i = 0; i < stuecke && n > 0; i++) {
      const m = Math.ceil(n / (stuecke - i));
      out.push({ art, mann: m });
      n -= m;
    }
  }
  return out.filter((x) => x.mann > 0);
}

export function schlachtAufstellen(a: Aufstellung): SchlachtStand {
  const zf = zufallFolge(a.seed);
  const gelaende: Gelaende = { huegel: [], wald: [], fluss: null, mauer: null };
  if (a.ort === 'kloster' || a.ort === 'stadt' || a.ort === 'franken') {
    gelaende.mauer = { x: F.breite / 2 + (zf() - 0.5) * F.breite * 0.2, y: F.hoehe * (0.2 + zf() * 0.06), r: a.ort === 'kloster' ? 95 : 130, tor: Math.PI / 2 + (zf() - 0.5) * 0.8 };
  }
  if (a.fluss) gelaende.fluss = { y: F.hoehe * (0.52 + (zf() - 0.5) * 0.08), schwung: 25 + zf() * 35, furtX: F.breite * (0.2 + zf() * 0.6), furtBreite: 100 };
  const nHuegel = 1 + Math.floor(zf() * 2);
  for (let i = 0; i < nHuegel; i++) gelaende.huegel.push({ x: F.breite * (0.15 + zf() * 0.7), y: F.hoehe * (0.35 + zf() * 0.4), r: 60 + zf() * 45 });
  const nWald = 2 + Math.floor(zf() * 3);
  for (let i = 0; i < nWald; i++) {
    const seite = zf() < 0.5 ? F.breite * (0.06 + zf() * 0.2) : F.breite * (0.74 + zf() * 0.2);
    gelaende.wald.push({ x: seite, y: F.hoehe * (0.25 + zf() * 0.55), r: 50 + zf() * 50 });
  }

  const trupps: Trupp[] = [];
  let id = 1;
  const wir = unsereTrupps(a.krieger, a.hoechstensTrupps);
  wir.forEach((t, i) => {
    const x = F.breite / 2 + (i - (wir.length - 1) / 2) * 130;
    const y = t.art === 'bogen' ? F.hoehe - 140 : F.hoehe - 200;
    trupps.push(neuerTrupp(id++, 'wir', t.art, t.mann, x, y, -Math.PI / 2));
  });
  const feind = feindTrupps(a);
  const mx = gelaende.mauer?.x ?? F.breite / 2, my = gelaende.mauer?.y ?? 220;
  feind.forEach((t, i) => {
    const winkel = Math.PI / 2 + (i - (feind.length - 1) / 2) * 0.7;
    const abstand = t.art === 'schuetze' ? 30 : t.art === 'reiter' ? 170 : 110;
    const x = Math.max(40, Math.min(F.breite - 40, mx + Math.cos(winkel) * abstand + (t.art === 'reiter' ? (i % 2 ? 200 : -200) : 0)));
    const y = Math.max(40, my + Math.sin(winkel) * abstand * 0.8);
    trupps.push(neuerTrupp(id++, 'feind', t.art, t.mann, x, y, Math.PI / 2));
  });
  return { zeit: 0, trupps, gelaende, seed: a.seed, ende: null, wirStaerke: a.staerke ?? 1 };
}

function neuerTrupp(id: number, seite: Seite, art: Art, mann: number, x: number, y: number, richtung: number): Trupp {
  return { id, seite, art, x, y, richtung, mann, start: mann, mut: 1, befehl: { art: 'halten' }, zustand: 'kaempft', ruhe: 99 };
}

// ---------- Gelände ----------

const imKreis = (k: Kreis, x: number, y: number) => (x - k.x) ** 2 + (y - k.y) ** 2 < k.r * k.r;

export function flussY(g: Gelaende, x: number): number {
  const f = g.fluss!;
  return f.y + Math.sin((x / F.breite) * Math.PI * 2) * f.schwung;
}

function imFluss(g: Gelaende, x: number, y: number): 'fluss' | 'furt' | null {
  if (!g.fluss) return null;
  if (Math.abs(y - flussY(g, x)) > 22) return null;
  return Math.abs(x - g.fluss.furtX) < g.fluss.furtBreite / 2 ? 'furt' : 'fluss';
}

function anMauer(g: Gelaende, x: number, y: number): boolean {
  const m = g.mauer;
  if (!m) return false;
  const d = Math.hypot(x - m.x, y - m.y);
  if (Math.abs(d - m.r) > 10) return false;
  const w = Math.atan2(y - m.y, x - m.x);
  const zumTor = Math.abs(Math.atan2(Math.sin(w - m.tor), Math.cos(w - m.tor)));
  return zumTor > 0.35;
}

function tempoFaktor(g: Gelaende, x: number, y: number): number {
  let f = 1;
  if (g.wald.some((k) => imKreis(k, x, y))) f *= G.waldTempo;
  const fl = imFluss(g, x, y);
  if (fl === 'fluss') f *= G.flussTempo;
  if (fl === 'furt') f *= G.furtTempo;
  if (anMauer(g, x, y)) f *= G.mauerTempo;
  return f;
}

function abwehrFaktor(g: Gelaende, t: Trupp): number {
  let f = 1;
  if (g.huegel.some((k) => imKreis(k, t.x, t.y))) f *= G.huegelAbwehr;
  if (imFluss(g, t.x, t.y)) f *= G.furtAbwehr;
  const m = g.mauer;
  if (m && Math.hypot(t.x - m.x, t.y - m.y) < m.r + 6) f *= G.mauerAbwehr;
  return f;
}

// ---------- Befehle ----------

export function befehlen(s: SchlachtStand, truppId: number, b: Befehl): void {
  const t = s.trupps.find((x) => x.id === truppId);
  if (!t || t.zustand !== 'kaempft' || t.seite !== 'wir') return;
  t.befehl = b;
}

const lebt = (t: Trupp) => t.zustand === 'kaempft' || t.zustand === 'flieht';

function naechster(s: SchlachtStand, t: Trupp, nur: (x: Trupp) => boolean = () => true): Trupp | null {
  let best: Trupp | null = null, bd = Infinity;
  for (const o of s.trupps) {
    if (o.seite === t.seite || o.zustand !== 'kaempft' || !nur(o)) continue;
    const d = Math.hypot(o.x - t.x, o.y - t.y);
    if (d < bd) { bd = d; best = o; }
  }
  return best;
}

/** Einfache Führung für eine Seite: Fernkämpfer schießen, die anderen greifen den Nächsten an. */
export function selbstFuehren(s: SchlachtStand, seite: Seite): void {
  const unsere = s.trupps.filter((t) => t.seite === seite && t.zustand === 'kaempft');
  const gegner = s.trupps.filter((t) => t.seite !== seite && t.zustand === 'kaempft');
  const kraft = (l: Trupp[]) => l.reduce((a, t) => a + t.mann * werte.arten[t.art].angriff, 0);
  const ueberlegen = kraft(unsere) > kraft(gegner) * 1.4;
  for (const t of unsere) {
    const w = werte.arten[t.art] as { reichweite?: number };
    const ziel = naechster(s, t);
    if (!ziel) { t.befehl = { art: 'halten' }; continue; }
    const d = Math.hypot(ziel.x - t.x, ziel.y - t.y);
    if (w.reichweite) { t.befehl = d < w.reichweite * 0.9 ? { art: 'halten' } : { art: 'angreifen', ziel: ziel.id }; continue; }
    if (seite === 'feind') {
      // Verteidiger warten an der Mauer, bis jemand nahe kommt; Reiter suchen schwache Ziele
      if (t.art === 'reiter' && s.zeit > 25) {
        const weich = naechster(s, t, (o) => o.art === 'bogen' || o.mut < 0.5) ?? ziel;
        t.befehl = { art: 'angreifen', ziel: weich.id };
      } else if (ueberlegen || d < 230 || s.zeit > 150) t.befehl = { art: 'angreifen', ziel: ziel.id };
      else t.befehl = { art: 'halten' };
    } else t.befehl = { art: 'angreifen', ziel: ziel.id };
  }
}

// ---------- Ablauf ----------

/** Rechnet die Schlacht um "sekunden" weiter, in festen Takten. */
export function schlachtWeiter(s: SchlachtStand, sekunden: number, wirSelbst = false): void {
  const dt = werte.takt;
  let rest = sekunden;
  while (rest > 1e-9 && !s.ende) {
    const schritt = Math.min(dt, rest);
    if (Math.round(s.zeit / dt) % 10 === 0) {
      selbstFuehren(s, 'feind');
      if (wirSelbst) selbstFuehren(s, 'wir');
    }
    takt(s, schritt);
    s.zeit += schritt;
    rest -= schritt;
    pruefeEnde(s);
  }
}

function winkelDiff(a: number, b: number): number {
  return Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
}

function drehen(t: Trupp, ziel: number, dt: number): void {
  const d = Math.atan2(Math.sin(ziel - t.richtung), Math.cos(ziel - t.richtung));
  const max = 1.2 * dt;
  t.richtung += Math.max(-max, Math.min(max, d));
}

function takt(s: SchlachtStand, dt: number): void {
  const g = s.gelaende;
  const schaden = new Map<number, { tote: number; flanke: number }>();
  const treffen = (ziel: Trupp, tote: number, flanke: number) => {
    const e = schaden.get(ziel.id) ?? { tote: 0, flanke: 1 };
    e.tote += tote; e.flanke = Math.max(e.flanke, flanke);
    schaden.set(ziel.id, e);
  };

  for (const t of s.trupps) {
    if (!lebt(t)) continue;
    const w = werte.arten[t.art] as { tempo: number; angriff: number; abwehr: number; reichweite?: number; fern?: number; ansturm?: number };
    let tempo = w.tempo * tempoFaktor(g, t.x, t.y);
    if (t.befehl.art === 'schildwall') tempo *= K.schildwallTempo;

    // Wohin?
    let zielX: number | null = null, zielY: number | null = null;
    let gegner: Trupp | null = null;
    if (t.zustand === 'flieht' || t.befehl.art === 'rueckzug') {
      zielX = t.x; zielY = t.seite === 'wir' ? F.hoehe + 50 : -50;
      if (t.zustand === 'flieht') tempo *= 1.1;
    } else if (t.befehl.art === 'gehen') {
      zielX = t.befehl.x; zielY = t.befehl.y;
      if (Math.hypot(zielX - t.x, zielY - t.y) < 6) t.befehl = { art: 'halten' };
    } else if (t.befehl.art === 'angreifen') {
      const zielId = t.befehl.ziel;
      gegner = s.trupps.find((o) => o.id === zielId && lebt(o)) ?? null;
      if (!gegner) t.befehl = { art: 'halten' };
      else { zielX = gegner.x; zielY = gegner.y; }
    }

    // Nahkampf: berührt jemand von der anderen Seite?
    const nah = s.trupps.filter((o) => o.seite !== t.seite && lebt(o) && Math.hypot(o.x - t.x, o.y - t.y) < radius(o) + radius(t) + 6);
    const kaempft = t.zustand === 'kaempft' && t.befehl.art !== 'rueckzug';
    // Ein neuer Befehl gilt sofort: wer woanders hin soll oder einen anderen Gegner angreifen soll,
    // löst sich aus dem Gedränge (langsamer, und die Gegner schlagen weiter zu).
    const loesen = kaempft && nah.length > 0 &&
      (t.befehl.art === 'gehen' || (t.befehl.art === 'angreifen' && gegner !== null && !nah.includes(gegner)));
    if (loesen) tempo *= K.loesenTempo;

    if (kaempft && nah.length && !loesen) {
      const opfer = nah.find((o) => o === gegner) ?? nah[0];
      const blick = Math.atan2(opfer.y - t.y, opfer.x - t.x);
      drehen(t, blick, dt);
      // Flanke: von wo kommt der Angriff aus Sicht des Opfers?
      const vonWo = winkelDiff(opfer.richtung, Math.atan2(t.y - opfer.y, t.x - opfer.x));
      const flanke = vonWo < Math.PI / 3 ? 1 : vonWo < (2 * Math.PI) / 3 ? K.flanke : K.ruecken;
      let abwehr = (werte.arten[opfer.art].abwehr) * abwehrFaktor(g, opfer);
      if (opfer.befehl.art === 'schildwall' && flanke === 1 && opfer.zustand === 'kaempft') abwehr *= K.schildwallFront;
      let angriff = w.angriff * (t.seite === 'wir' ? s.wirStaerke ?? 1 : 1);
      if (w.ansturm && t.ruhe > 3) angriff *= w.ansturm; // Reiter treffen beim ersten Zusammenstoß hart
      const flieht = opfer.zustand === 'flieht' ? K.fliehendeSchaden : 1;
      treffen(opfer, (t.mann * angriff * K.nahSchaden * flanke * flieht * dt) / abwehr, flanke);
      t.ruhe = 0;
    } else if (kaempft && w.reichweite && w.fern) {
      // Fernkampf auf den nächsten Gegner in Reichweite
      const reich = w.reichweite * (g.huegel.some((k) => imKreis(k, t.x, t.y)) ? G.huegelReichweite : 1);
      // Mit Befehl schießen sie nur auf ihr Ziel (und gehen näher heran), sonst auf den Nächsten
      const ziel = gegner ?? naechster(s, t);
      if (ziel && Math.hypot(ziel.x - t.x, ziel.y - t.y) < reich) {
        drehen(t, Math.atan2(ziel.y - t.y, ziel.x - t.x), dt);
        let schutz = g.wald.some((k) => imKreis(k, ziel.x, ziel.y)) ? G.waldFernschutz : 1;
        const vonWo = winkelDiff(ziel.richtung, Math.atan2(t.y - ziel.y, t.x - ziel.x));
        if (ziel.befehl.art === 'schildwall' && vonWo < Math.PI / 3) schutz *= K.schildwallFern;
        treffen(ziel, (t.mann * w.fern * K.fernSchaden * schutz * dt) / (werte.arten[ziel.art].abwehr * abwehrFaktor(g, ziel)), 1);
        if (gegner === ziel) { zielX = null; zielY = null; } // stehen bleiben und schießen
      }
    }

    // Bewegen (nicht, solange man im Nahkampf steckt, außer bei Flucht und Rückzug)
    const festgehalten = kaempft && nah.length > 0 && !loesen;
    if (zielX !== null && zielY !== null && !festgehalten) {
      const dx = zielX - t.x, dy = zielY - t.y, d = Math.hypot(dx, dy);
      if (d > 1) {
        const step = Math.min(d, tempo * dt);
        t.x += (dx / d) * step; t.y += (dy / d) * step;
        drehen(t, Math.atan2(dy, dx), dt * 2);
      }
    }
    t.x = Math.max(10, Math.min(F.breite - 10, t.x));
    t.ruhe += dt;
  }

  // Trupps einer Seite schieben sich nicht ineinander
  for (const a of s.trupps) for (const b of s.trupps) {
    if (a.id >= b.id || a.seite !== b.seite || !lebt(a) || !lebt(b)) continue;
    const d = Math.hypot(b.x - a.x, b.y - a.y), min = radius(a) + radius(b);
    if (d > 0 && d < min) {
      const p = (min - d) / 2;
      a.x -= ((b.x - a.x) / d) * p; a.y -= ((b.y - a.y) / d) * p;
      b.x += ((b.x - a.x) / d) * p; b.y += ((b.y - a.y) / d) * p;
    }
  }

  // Verluste und Mut
  for (const t of s.trupps) {
    if (!lebt(t)) continue;
    const e = schaden.get(t.id);
    if (e) {
      const tote = Math.min(t.mann, e.tote);
      t.mann -= tote;
      t.mut -= (tote / t.start) * K.mutVerlustProTotem * e.flanke + K.mutStressProSekunde * e.flanke * dt;
      t.ruhe = 0;
    } else if (t.ruhe > 2) {
      t.mut = Math.min(1, t.mut + K.mutErholungProSekunde * dt * (werte.arten[t.art].mut + 0.5));
    }
    if (t.mann < 0.5) { t.zustand = 'tot'; t.mann = 0; continue; }
    if (t.zustand === 'kaempft' && t.mut < K.fliehenUnter * (1.5 - werte.arten[t.art].mut * 0.5)) t.zustand = 'flieht';
    else if (t.zustand === 'flieht' && t.mut > K.sammelnAb && !naechster(s, t, (o) => Math.hypot(o.x - t.x, o.y - t.y) < 200)) {
      t.zustand = 'kaempft'; t.befehl = { art: 'halten' };
    }
    // Am eigenen Rand angekommen: bei den Schiffen in Sicherheit, oder vom Feld geflohen
    if ((t.seite === 'wir' && t.y > F.hoehe - F.schiffsZone / 2 && (t.zustand === 'flieht' || t.befehl.art === 'rueckzug'))
      || (t.seite === 'feind' && t.y < 15 && t.zustand === 'flieht')) t.zustand = 'gerettet';
  }
}

function pruefeEnde(s: SchlachtStand): void {
  const steht = (seite: Seite) => s.trupps.some((t) => t.seite === seite && t.zustand === 'kaempft' && t.befehl.art !== 'rueckzug');
  if (!steht('feind')) s.ende = { sieg: true };
  else if (!steht('wir')) s.ende = { sieg: false };
}

/** Wie viele unserer Männer noch leben (auch Geflohene und Gerettete). */
export function ueberlebende(s: SchlachtStand): number {
  return Math.round(s.trupps.filter((t) => t.seite === 'wir').reduce((a, t) => a + t.mann, 0));
}

export function staerke(s: SchlachtStand, seite: Seite): number {
  return Math.round(s.trupps.filter((t) => t.seite === seite && t.zustand !== 'tot').reduce((a, t) => a + t.mann, 0));
}

// ---------- Aufstellphase ----------

/** Der Bereich, in dem wir vor dem Kampf unsere Trupps hinstellen dürfen. */
export function aufstellBereich(): { x0: number; x1: number; y0: number; y1: number } {
  const A = werte.aufstellung;
  return { x0: A.rand, x1: F.breite - A.rand, y0: F.hoehe * A.obenAnteil, y1: F.hoehe - F.schiffsZone - A.rand };
}

/** Stellt einen unserer Trupps vor Beginn um. Nur solange die Zeit noch nicht läuft. */
export function aufstellen(s: SchlachtStand, truppId: number, x: number, y: number): boolean {
  if (s.zeit > 0 || s.ende) return false;
  const t = s.trupps.find((o) => o.id === truppId && o.seite === 'wir' && o.zustand === 'kaempft');
  if (!t) return false;
  const b = aufstellBereich();
  t.x = Math.max(b.x0, Math.min(b.x1, x));
  t.y = Math.max(b.y0, Math.min(b.y1, y));
  // die anderen eigenen Trupps sanft beiseiteschieben
  for (let runde = 0; runde < 4; runde++) {
    for (const o of s.trupps) {
      if (o === t || o.seite !== 'wir' || o.zustand !== 'kaempft') continue;
      const d = Math.hypot(o.x - t.x, o.y - t.y), min = radius(o) + radius(t);
      if (d >= min) continue;
      const nx = d > 0.01 ? (o.x - t.x) / d : 1, ny = d > 0.01 ? (o.y - t.y) / d : 0;
      o.x = Math.max(b.x0, Math.min(b.x1, t.x + nx * min));
      o.y = Math.max(b.y0, Math.min(b.y1, t.y + ny * min));
    }
  }
  return true;
}
