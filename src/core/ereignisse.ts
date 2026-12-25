// Ereignisse mit Entscheidungen: Händler, Skalden, Stürme, Fehden …
// Alle Ereignisse stehen als Daten in src/data/ereignisse.json. Hier gibt es keine Anzeige.
// Ein Ereignis kommt zu einem vorher festgelegten Zeitpunkt, damit das Nachrechnen
// nach langer Abwesenheit dasselbe ergibt wie das Zuschauen.
import ereignisDaten from '../data/ereignisse.json';
import { type Daten, ort } from './daten';
import { weglaengeKm } from './geo';
import { LAGERPLATZ, lagerBelegt, lejrePreis } from './handel';
import { an } from './schalter';
import { aktuelleBeute, aktuelleWachsamkeit, bevoelkerung, hoechstensSchiffe, type Meldung, type Spielstand, verteidigung, wuerfeln } from './regeln';

const STUNDE = 3_600_000;
const TAG = 24 * STUNDE;

export type Vorrat = 'silber' | 'nahrung' | 'eisen' | 'leute' | 'krieger';
const VORRAT: Vorrat[] = ['silber', 'nahrung', 'eisen', 'leute', 'krieger'];

/** Was eine Entscheidung bewirkt (fertig ausgerechnet). */
export interface Folgen {
  silber?: number; nahrung?: number; eisen?: number; leute?: number; krieger?: number; ruhm?: number;
  /** Waren ins Lager */
  waren?: Record<string, number>;
  /** So viele neue Schiffe liegen sofort im Hafen */
  schiff?: number;
  /** Schiffe auf See kommen so viele Stunden später an */
  sturmStunden?: number;
  /** Teil der Ladung heimkehrender Schiffe geht verloren (0..1) */
  ladungVerlust?: number;
  /** Teil der Mannschaft auf See geht verloren (0..1) */
  mannschaftVerlust?: number;
  /** So viele Krieger werden wieder Bauern */
  kriegerZuLeute?: number;
  /** Das Ziel ist ausgespäht: Verteidigung bekannt, Wachen abgezogen, volle Beute */
  zielVerraten?: boolean;
  /** Das Ziel wird wachsamer */
  zielWache?: number;
  /** So viele Tage kein Überfall auf das Ziel */
  friedenTage?: number;
}

/** Folgen, wie sie in der Datendatei stehen: dazu Anteile vom Vorrat und von der Beute des Ziels. */
type FolgenRoh = Folgen & { anteil?: Partial<Record<Vorrat, number>>; silberZiel?: number };

interface WahlRoh { id: string; kosten?: Partial<Record<Vorrat, number>>; folgen?: FolgenRoh; wurf?: { chance: number; gut: FolgenRoh; schlecht: FolgenRoh } }

export interface EreignisArt {
  id: string;
  gewicht: number;
  wiederholungNachTagen?: number;
  fristStunden?: number;
  /** false: Zahlen wachsen nicht mit der Zahl der Fahrten */
  stufe?: boolean;
  bedingung?: Record<string, number | boolean | string>;
  standard?: string;
  wahl?: WahlRoh[];
  sofort?: { folgen?: FolgenRoh; wurf?: { chance: number; gut: FolgenRoh; schlecht: FolgenRoh } };
}

export const EREIGNIS_WERTE = ereignisDaten;
export const EREIGNISSE: EreignisArt[] = ereignisDaten.ereignisse as EreignisArt[];

/** Eine Möglichkeit, fertig ausgerechnet. */
export interface Moeglichkeit {
  id: string;
  kosten: Partial<Record<Vorrat, number>>;
  folgen: Folgen;
  wurf?: { chance: number; gut: Folgen; schlecht: Folgen };
}

/** Eine offene Entscheidung, die auf den Spieler wartet. */
export interface Entscheidung {
  ereignis: string;
  zeit: number;
  /** Bis dahin muss man sich entscheiden, sonst nimmt das Spiel die Möglichkeit "standard" */
  frist: number;
  ziel?: string;
  standard: string;
  wahl: Moeglichkeit[];
}

export interface EreignisStand {
  /** Zeitpunkt des nächsten Ereignisses (0 = noch nicht geplant, erst nach der ersten Heimkehr) */
  naechstes: number;
  offen: Entscheidung | null;
  /** Wann welches Ereignis zuletzt kam */
  zuletzt: Record<string, number>;
  /** Frieden mit Orten: bis dahin kein Überfall */
  frieden: Record<string, number>;
}

export type EreignisMeldung = {
  zeit: number; art: 'ereignis'; ereignis: string;
  /** true: eine neue Entscheidung wartet */
  neu?: boolean;
  wahl?: string;
  /** Ergebnis eines Wurfs */
  ausgang?: 'gut' | 'schlecht';
  /** Die Frist war um, das Spiel hat entschieden */
  auto?: boolean;
  ziel?: string;
  kosten?: Partial<Record<Vorrat, number>>;
  folgen?: Folgen;
};

// ---------- Spielstand ----------

/** Für neue und alte Spielstände. Wer schon heimgekehrt ist, bekommt bald das erste Ereignis. */
export function ereignisseErgaenzen(st: Spielstand): void {
  if (st.ereignisse) return;
  st.ereignisse = { naechstes: 0, offen: null, zuletzt: {}, frieden: {} };
  const schonDaheimGewesen = (st.saga?.siege ?? 0) > 0 || st.meldungen.some((m) => m.art === 'heimkehr');
  if (schonDaheimGewesen) st.ereignisse.naechstes = st.jetzt + ereignisDaten.ersteNachStunden * STUNDE;
}

/** Wann das nächste Ereignis oder die Frist der offenen Entscheidung kommt. */
export function ereignisZeit(st: Spielstand): number {
  const e = st.ereignisse;
  if (!e || !an('ereignisse')) return Infinity;
  if (e.offen) return e.offen.frist;
  return e.naechstes > 0 ? e.naechstes : Infinity;
}

export function offeneEntscheidung(st: Spielstand): Entscheidung | null {
  return an('ereignisse') ? st.ereignisse?.offen ?? null : null;
}

export function imFrieden(st: Spielstand, zielId: string): boolean {
  return an('ereignisse') && (st.ereignisse?.frieden[zielId] ?? 0) > st.jetzt;
}

export function friedenBis(st: Spielstand, zielId: string): number {
  return st.ereignisse?.frieden[zielId] ?? 0;
}

/** Wird in ereignisseAbarbeiten aufgerufen, nachdem alles andere zu diesem Zeitpunkt erledigt ist. */
export function ereignissePruefen(d: Daten, st: Spielstand, neu: Meldung[]): void {
  const e = st.ereignisse;
  if (!e || !an('ereignisse')) return;
  if (e.naechstes === 0) {
    // Das erste Ereignis kommt kurz nach der ersten Heimkehr
    const h = st.meldungen.find((m) => m.art === 'heimkehr') ?? neu.find((m) => m.art === 'heimkehr');
    if (!h) return;
    e.naechstes = Math.max(st.jetzt, h.zeit + ereignisDaten.ersteNachStunden * STUNDE);
  }
  for (;;) {
    if (e.offen) {
      if (e.offen.frist > st.jetzt) return;
      const zeit = e.offen.frist;
      const m = waehlen(d, st, e.offen, e.offen.standard, zeit);
      m.auto = true;
      neu.push(m);
      e.offen = null;
      e.naechstes = zeit + abstand(st);
    } else if (e.naechstes <= st.jetzt) {
      feuern(d, st, e.naechstes, neu);
    } else return;
  }
}

/** Der Spieler entscheidet sich. Gibt die Meldung mit dem Ergebnis zurück oder einen Fehler (Textschlüssel). */
export function entscheiden(d: Daten, st: Spielstand, wahl: string): EreignisMeldung | string {
  const offen = offeneEntscheidung(st);
  if (!offen) return 'fehler.keineEntscheidung';
  const m = offen.wahl.find((w) => w.id === wahl);
  if (!m) return 'fehler.keineEntscheidung';
  const grund = kannWaehlen(st, m);
  if (grund) return grund;
  const meldung = waehlen(d, st, offen, wahl, st.jetzt);
  st.ereignisse!.offen = null;
  st.ereignisse!.naechstes = st.jetzt + abstand(st);
  st.meldungen.push(meldung);
  return meldung;
}

/** Reicht der Vorrat für die Kosten dieser Möglichkeit? null = ja, sonst ein Grund. */
export function kannWaehlen(st: Spielstand, m: Moeglichkeit): string | null {
  const fehler: Record<Vorrat, string> = {
    silber: 'fehler.zuWenigSilber', nahrung: 'fehler.ereignisNahrung', eisen: 'fehler.zuWenigEisen', leute: 'fehler.zuWenigLeute', krieger: 'fehler.zuWenigKrieger',
  };
  for (const k of VORRAT) if ((m.kosten[k] ?? 0) > Math.floor(st[k])) return fehler[k];
  return null;
}

// ---------- Innen ----------

function abstand(st: Spielstand): number {
  const w = ereignisDaten;
  return (w.abstandStundenMin + (w.abstandStundenMax - w.abstandStundenMin) * wuerfeln(st)) * STUNDE;
}

function stufe(st: Spielstand): number {
  return Math.min(ereignisDaten.stufeHoechstens, 1 + st.fahrten * ereignisDaten.stufeProFahrt);
}

/** Orte, um die es bei einem Ereignis gehen kann: nahe und reiche zuerst. */
function zielKandidaten(d: Daten, st: Spielstand, art: string, zeit: number): { id: string; gewicht: number }[] {
  return d.orte
    .filter((o) => o.art === 'ort' && o.beute && !st.besitz[o.id] && d.wege[`${d.heimat}>${o.id}`] && (st.ereignisse?.frieden[o.id] ?? 0) <= zeit)
    .filter((o) => art !== 'koenig' || ((o.staerke ?? 0) >= 3 && o.kampf !== 'kloster'))
    .map((o) => ({ id: o.id, gewicht: o.beute!.silber / Math.max(100, weglaengeKm(d.wege[`${d.heimat}>${o.id}`])) }));
}

function bedingungErfuellt(d: Daten, st: Spielstand, ea: EreignisArt, zeit: number): boolean {
  const zuletzt = st.ereignisse!.zuletzt[ea.id];
  if (zuletzt !== undefined && zeit < zuletzt + (ea.wiederholungNachTagen ?? 0) * TAG) return false;
  for (const [k, w] of Object.entries(ea.bedingung ?? {})) {
    if (k === 'siege' && (st.saga?.siege ?? 0) < (w as number)) return false;
    if (k === 'klostersiege' && (st.saga?.klostersiege ?? 0) < (w as number)) return false;
    if (k === 'fahrten' && st.fahrten < (w as number)) return false;
    if (k === 'ruhm' && st.ruhm < (w as number)) return false;
    if (k === 'nahrungUnter' && st.nahrung >= (w as number)) return false;
    if ((VORRAT as string[]).includes(k) && st[k as Vorrat] < (w as number)) return false;
    if (k === 'schiffAufSee' && !st.schiffe.some((s) => s.zustand === 'hinfahrt' || s.zustand === 'heimfahrt')) return false;
    if (k === 'platzFuerSchiff' && st.schiffe.length >= hoechstensSchiffe(d, st)) return false;
    if (k === 'ziel' && !zielKandidaten(d, st, w as string, zeit).length) return false;
  }
  return true;
}

function zufallsWahl<T extends { gewicht: number }>(st: Spielstand, liste: T[]): T {
  const summe = liste.reduce((n, x) => n + x.gewicht, 0);
  let w = wuerfeln(st) * summe;
  return liste.find((x) => (w -= x.gewicht) <= 0) ?? liste[liste.length - 1];
}

function aufloesen(d: Daten, st: Spielstand, f: FolgenRoh | undefined, faktor: number, ziel?: string): Folgen {
  const r: Folgen = {};
  if (!f) return r;
  for (const k of VORRAT) {
    let n = (f[k] ?? 0) * faktor;
    const a = f.anteil?.[k];
    if (a) n += Math.round(st[k] * a);
    if (k === 'silber' && f.silberZiel && ziel) n += (ort(d, ziel).beute?.silber ?? 0) * f.silberZiel;
    if (n) r[k] = Math.round(n);
  }
  if (f.ruhm) r.ruhm = f.ruhm;
  if (f.waren) r.waren = Object.fromEntries(Object.entries(f.waren).map(([w, n]) => [w, Math.round(n * faktor)]));
  if (f.kriegerZuLeute) r.kriegerZuLeute = Math.round(f.kriegerZuLeute * faktor);
  for (const k of ['schiff', 'sturmStunden', 'ladungVerlust', 'mannschaftVerlust', 'zielVerraten', 'zielWache', 'friedenTage'] as const) {
    if (f[k] !== undefined) (r as Record<string, unknown>)[k] = f[k];
  }
  return r;
}

/** Ein bestimmtes Ereignis sofort auslösen (für Prüfungen und den Testmodus). */
export function ereignisAusloesen(d: Daten, st: Spielstand, id: string): Meldung[] {
  const ea = EREIGNISSE.find((x) => x.id === id);
  if (!ea || !st.ereignisse || st.ereignisse.offen) return [];
  const neu: Meldung[] = [];
  feuern(d, st, st.jetzt, neu, ea);
  st.meldungen.push(...neu);
  return neu;
}

function feuern(d: Daten, st: Spielstand, zeit: number, neu: Meldung[], erzwungen?: EreignisArt): void {
  const e = st.ereignisse!;
  const moeglich = erzwungen ? [erzwungen] : EREIGNISSE.filter((ea) => bedingungErfuellt(d, st, ea, zeit));
  if (!moeglich.length) { e.naechstes = zeit + abstand(st); return; }
  // Das allererste Ereignis steht fest (in der Datendatei "erstes")
  const erstes = Object.keys(e.zuletzt).length === 0 ? moeglich.find((x) => x.id === ereignisDaten.erstes) : undefined;
  const ea = erzwungen ?? erstes ?? zufallsWahl(st, moeglich);
  e.zuletzt[ea.id] = zeit;
  const zielArt = ea.bedingung?.ziel as string | undefined;
  const kandidaten = zielArt ? zielKandidaten(d, st, zielArt, zeit) : [];
  if (zielArt && !kandidaten.length) { e.naechstes = zeit + abstand(st); return; }
  const ziel = zielArt ? zufallsWahl(st, kandidaten).id : undefined;
  const faktor = ea.stufe === false ? 1 : stufe(st);
  const loesen = (w: WahlRoh): Moeglichkeit => ({
    id: w.id,
    kosten: aufloesen(d, st, w.kosten, faktor) as Partial<Record<Vorrat, number>>,
    folgen: aufloesen(d, st, w.folgen, faktor, ziel),
    ...(w.wurf ? { wurf: { chance: w.wurf.chance, gut: aufloesen(d, st, w.wurf.gut, faktor, ziel), schlecht: aufloesen(d, st, w.wurf.schlecht, faktor, ziel) } } : {}),
  });
  if (ea.sofort || !ea.wahl?.length) {
    // Wirkt sofort, nur eine Meldung
    const m = loesen({ id: 'sofort', ...ea.sofort });
    const ausgang = ausfuehren(d, st, m, zeit, ziel);
    neu.push({ zeit, art: 'ereignis', ereignis: ea.id, ...(ziel ? { ziel } : {}), ...ausgang });
    e.naechstes = zeit + abstand(st);
    return;
  }
  const wahl = ea.wahl.map(loesen);
  const standard = ea.standard && wahl.some((w) => w.id === ea.standard) ? ea.standard : wahl[wahl.length - 1].id;
  e.offen = { ereignis: ea.id, zeit, frist: zeit + (ea.fristStunden ?? ereignisDaten.fristStunden) * STUNDE, standard, wahl, ...(ziel ? { ziel } : {}) };
  neu.push({ zeit, art: 'ereignis', ereignis: ea.id, neu: true, ...(ziel ? { ziel } : {}) });
}

/** Eine Möglichkeit ausführen und die Meldung dazu bauen. */
function waehlen(d: Daten, st: Spielstand, offen: Entscheidung, wahl: string, zeit: number): EreignisMeldung {
  let m = offen.wahl.find((w) => w.id === wahl)!;
  // Kann man die Kosten nicht mehr zahlen (z. B. bei der Automatik), entfällt die Möglichkeit.
  if (kannWaehlen(st, m)) m = { id: m.id, kosten: {}, folgen: {} };
  const ausgang = ausfuehren(d, st, m, zeit, offen.ziel);
  return { zeit, art: 'ereignis', ereignis: offen.ereignis, wahl, ...(offen.ziel ? { ziel: offen.ziel } : {}), ...ausgang };
}

function ausfuehren(d: Daten, st: Spielstand, m: Moeglichkeit, zeit: number, ziel?: string): Pick<EreignisMeldung, 'ausgang' | 'kosten' | 'folgen'> {
  for (const k of VORRAT) if (m.kosten[k]) st[k] = Math.max(0, st[k] - m.kosten[k]!);
  let folgen = m.folgen;
  let ausgang: 'gut' | 'schlecht' | undefined;
  if (m.wurf) {
    ausgang = wuerfeln(st) < m.wurf.chance ? 'gut' : 'schlecht';
    folgen = { ...folgen, ...m.wurf[ausgang] };
  }
  const echt = anwenden(d, st, folgen, zeit, ziel);
  return { ...(ausgang ? { ausgang } : {}), ...(Object.keys(m.kosten).length ? { kosten: m.kosten } : {}), folgen: echt };
}

/** Folgen auf den Spielstand anwenden. Gibt zurück, was wirklich passiert ist. */
function anwenden(d: Daten, st: Spielstand, f: Folgen, zeit: number, ziel?: string): Folgen {
  const w = d.regeln.wirtschaft;
  const echt: Folgen = {};
  const neben = (k: Vorrat, n: number) => { if (n) echt[k] = (echt[k] ?? 0) + n; };
  if (f.silber) { const n = Math.max(-st.silber, f.silber); st.silber += n; neben('silber', Math.round(n)); }
  if (f.eisen) { const n = Math.max(-st.eisen, f.eisen); st.eisen += n; neben('eisen', Math.round(n)); }
  if (f.nahrung) { const n = Math.max(-st.nahrung, Math.min(w.nahrungLager - st.nahrung, f.nahrung)); st.nahrung += n; neben('nahrung', Math.round(n)); }
  for (const k of ['leute', 'krieger'] as const) {
    const roh = f[k];
    if (!roh) continue;
    const n = roh > 0 ? Math.min(roh, Math.max(0, w.hoechstensLeute - bevoelkerung(st))) : Math.max(-st[k], roh);
    st[k] += n;
    neben(k, Math.round(n));
  }
  if (f.kriegerZuLeute) {
    const n = Math.min(f.kriegerZuLeute, Math.floor(st.krieger));
    st.krieger -= n; st.leute += n;
    if (n) echt.kriegerZuLeute = n;
  }
  if (f.ruhm) { const n = Math.max(-st.ruhm, f.ruhm); st.ruhm += n; echt.ruhm = Math.round(n); }
  if (f.waren) {
    echt.waren = {};
    for (const [ware, menge] of Object.entries(f.waren)) {
      const passt = Math.max(0, Math.min(menge, LAGERPLATZ - lagerBelegt(st.lager)));
      if (passt > 0) st.lager[ware] = (st.lager[ware] ?? 0) + passt;
      // Was keinen Platz findet, wird gleich daheim verkauft
      const erloes = Math.floor((menge - passt) * lejrePreis(ware));
      if (erloes > 0) { st.silber += erloes; neben('silber', erloes); }
      echt.waren[ware] = menge;
    }
  }
  if (f.schiff) {
    let n = 0;
    for (let i = 0; i < f.schiff && st.schiffe.length < hoechstensSchiffe(d, st); i++, n++) {
      const namen = d.volk.schiffsnamen;
      st.schiffe.push({ id: st.naechsteSchiffNr, name: namen[(st.naechsteSchiffNr - 1) % namen.length], zustand: 'daheim', mannschaft: 0, auftrag: null, heimkehr: 0, ladung: { silber: 0, nahrung: 0, eisen: 0 }, waren: {}, bauFertig: 0 });
      st.naechsteSchiffNr++;
    }
    if (n) echt.schiff = n;
  }
  const aufSee = st.schiffe.filter((s) => s.zustand === 'hinfahrt' || s.zustand === 'heimfahrt');
  if (f.sturmStunden && aufSee.length) {
    for (const s of aufSee) {
      if (s.zustand === 'hinfahrt') s.auftrag!.ankunft += f.sturmStunden * STUNDE;
      else s.heimkehr += f.sturmStunden * STUNDE;
    }
    echt.sturmStunden = f.sturmStunden;
  }
  if (f.ladungVerlust) {
    for (const s of aufSee.filter((x) => x.zustand === 'heimfahrt')) {
      for (const k of ['silber', 'nahrung', 'eisen'] as const) s.ladung[k] = Math.floor(s.ladung[k] * (1 - f.ladungVerlust));
      for (const ware of Object.keys(s.waren)) s.waren[ware] = Math.floor(s.waren[ware] * (1 - f.ladungVerlust));
    }
    echt.ladungVerlust = f.ladungVerlust;
  }
  if (f.mannschaftVerlust) {
    for (const s of aufSee) s.mannschaft = Math.max(1, s.mannschaft - Math.round(s.mannschaft * f.mannschaftVerlust));
    echt.mannschaftVerlust = f.mannschaftVerlust;
  }
  if (ziel && st.ziele[ziel]) {
    const z = st.ziele[ziel];
    if (f.zielVerraten) {
      z.anteil = 1; z.wachsamkeit = 0; z.seit = zeit;
      const v = verteidigung(d, st, ziel, zeit);
      const g = d.regeln.kundschaft.schaetzungGrenzen;
      z.wissen = { schaetzung: v < g.schwach ? 'schwach' : v < g.mittel ? 'mittel' : 'stark', zeit };
      echt.zielVerraten = true;
    }
    if (f.zielWache) {
      z.anteil = aktuelleBeute(d, st, ziel, zeit);
      z.wachsamkeit = aktuelleWachsamkeit(d, st, ziel, zeit) + f.zielWache;
      z.seit = zeit;
      echt.zielWache = f.zielWache;
    }
    if (f.friedenTage) {
      st.ereignisse!.frieden[ziel] = zeit + f.friedenTage * TAG;
      echt.friedenTage = f.friedenTage;
    }
  }
  return echt;
}
