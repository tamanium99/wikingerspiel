// Die Spielregeln. Hier gibt es keine Anzeige, nur Rechnen.
// Alles hängt nur vom Spielstand und der Spielzeit ab, damit das Nachrechnen
// nach langer Abwesenheit genau dasselbe ergibt wie das Zuschauen.
import { type Beute, type Daten, ort, weg } from './daten';
import { weglaengeKm } from './geo';

const STUNDE = 3_600_000;
const TAG = 24 * STUNDE;
const SCHRITT = 10 * 60_000; // höchstens 10 Minuten am Stück rechnen

export type Auftrag =
  | { art: 'ueberfall'; ziel: string; abfahrt: number; ankunft: number; dauer: number }
  | { art: 'handel'; ziel: string; abfahrt: number; ankunft: number; dauer: number; silber: number };

export interface Schiff {
  id: number;
  name: string;
  zustand: 'daheim' | 'hinfahrt' | 'heimfahrt' | 'imBau';
  mannschaft: number;
  auftrag: Auftrag | null;
  heimkehr: number; // nur bei heimfahrt
  ladung: Beute;
  bauFertig: number; // nur bei imBau
}

export interface ZielZustand {
  anteil: number; // wie viel Beute zum Zeitpunkt "seit" da war (0..1)
  wachsamkeit: number; // zum Zeitpunkt "seit"
  seit: number;
  besucht: boolean;
}

export type Meldung =
  | { zeit: number; art: 'sieg'; schiff: string; ziel: string; verluste: number; beute: Beute }
  | { zeit: number; art: 'knapp'; schiff: string; ziel: string; verluste: number; ueberlebende: number }
  | { zeit: number; art: 'totalverlust'; schiff: string; ziel: string; mannschaft: number }
  | { zeit: number; art: 'handel'; schiff: string; ziel: string; eisen: number; silber: number }
  | { zeit: number; art: 'heimkehr'; schiff: string; mannschaft: number; ladung: Beute }
  | { zeit: number; art: 'schiffFertig'; schiff: string };

export interface Spielstand {
  version: 1;
  seed: number;
  wuerfe: number;
  jetzt: number;
  leute: number;
  krieger: number;
  nahrung: number;
  eisen: number;
  silber: number;
  schiffe: Schiff[];
  ziele: Record<string, ZielZustand>;
  fahrten: number;
  naechsteSchiffNr: number;
  meldungen: Meldung[];
}

export function neuesSpiel(d: Daten, jetzt: number, seed = Math.floor(Math.random() * 2 ** 31)): Spielstand {
  const s = d.volk.start;
  const ziele: Record<string, ZielZustand> = {};
  for (const o of d.orte) if (o.art === 'ziel') ziele[o.id] = { anteil: 1, wachsamkeit: 0, seit: jetzt, besucht: false };
  return {
    version: 1, seed, wuerfe: 0, jetzt,
    leute: s.leute, krieger: s.krieger, nahrung: s.nahrung, eisen: s.eisen, silber: s.silber,
    schiffe: [leeresSchiff(1, d.volk.schiffsnamen[0], 'daheim')],
    ziele, fahrten: 0, naechsteSchiffNr: 2, meldungen: [],
  };
}

function leeresSchiff(id: number, name: string, zustand: Schiff['zustand']): Schiff {
  return { id, name, zustand, mannschaft: 0, auftrag: null, heimkehr: 0, ladung: { silber: 0, nahrung: 0, eisen: 0 }, bauFertig: 0 };
}

// ---------- Hilfswerte ----------

export function fahrtDauer(d: Daten, st: Spielstand, zielId: string): number {
  const stunden = weglaengeKm(weg(d, zielId)) / d.regeln.zeit.kmProStunde;
  let ms = Math.round(stunden * STUNDE);
  if (st.fahrten === 0 && zielId === 'reric') ms = Math.min(ms, d.regeln.zeit.ersteFahrtHoechstensMinuten * 60_000);
  return ms;
}

export function aktuelleBeute(d: Daten, st: Spielstand, zielId: string, zeit = st.jetzt): number {
  const z = st.ziele[zielId];
  return Math.min(1, z.anteil + (zeit - z.seit) / (d.regeln.pluendern.erholungTage * TAG));
}

export function aktuelleWachsamkeit(d: Daten, st: Spielstand, zielId: string, zeit = st.jetzt): number {
  const z = st.ziele[zielId];
  return Math.max(0, z.wachsamkeit - ((zeit - z.seit) / TAG) * d.regeln.pluendern.wachsamkeitAbbauProTag);
}

export function verteidigung(d: Daten, st: Spielstand, zielId: string, zeit = st.jetzt): number {
  return (ort(d, zielId).verteidigung ?? 0) * (1 + aktuelleWachsamkeit(d, st, zielId, zeit));
}

export type Schaetzung = 'schwach' | 'mittel' | 'stark' | 'unbekannt';
export function schaetzung(d: Daten, st: Spielstand, zielId: string): Schaetzung {
  if (!ort(d, zielId).schaetzungSichtbar && !st.ziele[zielId].besucht) return 'unbekannt';
  const v = verteidigung(d, st, zielId);
  const g = d.regeln.pluendern.schaetzungGrenzen;
  return v < g.schwach ? 'schwach' : v < g.mittel ? 'mittel' : 'stark';
}

function mannschaftUnterwegs(st: Spielstand): number {
  return st.schiffe.reduce((a, s) => a + (s.zustand === 'hinfahrt' || s.zustand === 'heimfahrt' ? s.mannschaft : 0), 0);
}
export function bevoelkerung(st: Spielstand): number {
  return st.leute + st.krieger + mannschaftUnterwegs(st);
}

// ---------- Zufall (immer gleich bei gleichem Spielstand) ----------

function wuerfeln(st: Spielstand): number {
  let t = (st.seed + st.wuerfe++ * 0x6d2b79f5) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// ---------- Vorspulen ----------

function naechstesEreignis(st: Spielstand): number {
  let t = Infinity;
  for (const s of st.schiffe) {
    if (s.zustand === 'hinfahrt' && s.auftrag) t = Math.min(t, s.auftrag.ankunft);
    if (s.zustand === 'heimfahrt') t = Math.min(t, s.heimkehr);
    if (s.zustand === 'imBau') t = Math.min(t, s.bauFertig);
  }
  return t;
}

function wirtschaften(d: Daten, st: Spielstand, ms: number): void {
  const w = d.regeln.wirtschaft;
  const h = ms / STUNDE;
  const alle = bevoelkerung(st);
  // Leute wachsen gleichmäßig. Für die Nahrung zählt der Mittelwert, so ist das Ergebnis
  // gleich, egal ob in einem großen oder vielen kleinen Schritten gerechnet wird.
  let plus = 0;
  if (st.nahrung > 0 && alle < w.hoechstensLeute) {
    plus = Math.min(((w.grundwachstumLeuteProStunde * d.volk.bevoelkerungswachstum) / 100) * h, w.hoechstensLeute - alle);
  }
  const bauern = st.leute + plus / 2;
  st.nahrung += (bauern * w.nahrungProBauerProStunde - (alle + plus / 2) * w.nahrungVerbrauchProKopfProStunde) * h;
  st.nahrung = Math.max(0, Math.min(w.nahrungLager, st.nahrung));
  st.leute += plus;
  st.eisen += ((w.grundEisenProStunde * d.volk.eigenesEisen) / 100) * h;
}

/** Rechnet den Spielstand bis zum Zeitpunkt "bis" weiter. Gibt die neuen Meldungen zurück. */
export function vorspulen(d: Daten, st: Spielstand, bis: number): Meldung[] {
  const neu: Meldung[] = [];
  while (st.jetzt < bis) {
    const ziel = Math.min(bis, naechstesEreignis(st), st.jetzt + SCHRITT);
    wirtschaften(d, st, ziel - st.jetzt);
    st.jetzt = ziel;
    ereignisseAbarbeiten(d, st, neu);
  }
  ereignisseAbarbeiten(d, st, neu);
  st.meldungen.push(...neu);
  if (st.meldungen.length > 200) st.meldungen.splice(0, st.meldungen.length - 200);
  return neu;
}

function ereignisseAbarbeiten(d: Daten, st: Spielstand, neu: Meldung[]): void {
  for (;;) {
    const s = st.schiffe
      .filter((x) =>
        (x.zustand === 'hinfahrt' && x.auftrag!.ankunft <= st.jetzt) ||
        (x.zustand === 'heimfahrt' && x.heimkehr <= st.jetzt) ||
        (x.zustand === 'imBau' && x.bauFertig <= st.jetzt))
      .sort((a, b) => zeitpunkt(a) - zeitpunkt(b) || a.id - b.id)[0];
    if (!s) return;
    if (s.zustand === 'imBau') {
      s.zustand = 'daheim';
      st.krieger += d.regeln.schiff.kosten.leute; // die Leute werden die Mannschaft des neuen Schiffs
      neu.push({ zeit: s.bauFertig, art: 'schiffFertig', schiff: s.name });
    } else if (s.zustand === 'heimfahrt') {
      heimkehren(st, s, neu);
    } else if (s.auftrag!.art === 'ueberfall') {
      ueberfallen(d, st, s, neu);
    } else {
      handeln(d, st, s, neu);
    }
  }
}

function zeitpunkt(s: Schiff): number {
  return s.zustand === 'hinfahrt' ? s.auftrag!.ankunft : s.zustand === 'heimfahrt' ? s.heimkehr : s.bauFertig;
}

function heimkehren(st: Spielstand, s: Schiff, neu: Meldung[]): void {
  st.krieger += s.mannschaft;
  st.silber += s.ladung.silber;
  st.nahrung += s.ladung.nahrung;
  st.eisen += s.ladung.eisen;
  neu.push({ zeit: s.heimkehr, art: 'heimkehr', schiff: s.name, mannschaft: s.mannschaft, ladung: { ...s.ladung } });
  s.zustand = 'daheim';
  s.mannschaft = 0;
  s.auftrag = null;
  s.ladung = { silber: 0, nahrung: 0, eisen: 0 };
}

function zurueckSchicken(s: Schiff): void {
  const a = s.auftrag!;
  s.zustand = 'heimfahrt';
  s.heimkehr = a.ankunft + a.dauer;
}

function ueberfallen(d: Daten, st: Spielstand, s: Schiff, neu: Meldung[]): void {
  const a = s.auftrag!;
  const p = d.regeln.pluendern;
  const zeit = a.ankunft;
  const beuteAnteil = aktuelleBeute(d, st, a.ziel, zeit);
  const wache = aktuelleWachsamkeit(d, st, a.ziel, zeit);
  const abwehr = verteidigung(d, st, a.ziel, zeit);
  const kraft = s.mannschaft * (1 - p.zufallSpanne + 2 * p.zufallSpanne * wuerfeln(st));
  const verhaeltnis = abwehr > 0 ? kraft / abwehr : 99;

  let genommen = 0;
  if (verhaeltnis >= 1) {
    const verluste = Math.min(s.mannschaft, Math.round((s.mannschaft * 0.2) / verhaeltnis ** 1.5));
    s.mannschaft -= verluste;
    const voll = ort(d, a.ziel).beute!;
    const da = { silber: voll.silber * beuteAnteil, nahrung: voll.nahrung * beuteAnteil, eisen: voll.eisen * beuteAnteil };
    const summe = da.silber + da.nahrung + da.eisen;
    const tragbar = s.mannschaft * d.regeln.schiff.beuteProMann;
    const f = summe > tragbar ? tragbar / summe : 1;
    s.ladung = { silber: Math.floor(da.silber * f), nahrung: Math.floor(da.nahrung * f), eisen: Math.floor(da.eisen * f) };
    genommen = beuteAnteil * f;
    neu.push({ zeit, art: 'sieg', schiff: s.name, ziel: a.ziel, verluste, beute: { ...s.ladung } });
    zurueckSchicken(s);
  } else if (verhaeltnis >= p.knappVerlorenAb) {
    const verluste = Math.min(s.mannschaft, Math.round(s.mannschaft * (0.35 + (1 - verhaeltnis) * 1.2)));
    s.mannschaft -= verluste;
    neu.push({ zeit, art: 'knapp', schiff: s.name, ziel: a.ziel, verluste, ueberlebende: s.mannschaft });
    if (s.mannschaft > 0) zurueckSchicken(s);
    else schiffVerlieren(st, s);
  } else {
    neu.push({ zeit, art: 'totalverlust', schiff: s.name, ziel: a.ziel, mannschaft: s.mannschaft });
    schiffVerlieren(st, s);
  }
  st.ziele[a.ziel] = { anteil: Math.max(0, beuteAnteil - genommen), wachsamkeit: wache + p.wachsamkeitProUeberfall, seit: zeit, besucht: true };
}

function schiffVerlieren(st: Spielstand, s: Schiff): void {
  st.schiffe = st.schiffe.filter((x) => x !== s);
}

function handeln(d: Daten, st: Spielstand, s: Schiff, neu: Meldung[]): void {
  const a = s.auftrag as Extract<Auftrag, { art: 'handel' }>;
  const preis = ort(d, a.ziel).silberProEisen!;
  const eisen = Math.floor(a.silber / preis);
  const rest = a.silber - Math.round(eisen * preis);
  s.ladung = { silber: rest, nahrung: 0, eisen };
  neu.push({ zeit: a.ankunft, art: 'handel', schiff: s.name, ziel: a.ziel, eisen, silber: a.silber - rest });
  zurueckSchicken(s);
}

// ---------- Befehle des Spielers ----------
// Jeder Befehl gibt null zurück, wenn er geklappt hat, sonst einen Grund (Textschlüssel).

export function losfahren(
  d: Daten, st: Spielstand, schiffId: number, zielId: string, mannschaft: number, silber = 0,
): string | null {
  const s = st.schiffe.find((x) => x.id === schiffId);
  if (!s || s.zustand !== 'daheim') return 'fehler.schiffNichtDa';
  const o = ort(d, zielId);
  const r = d.regeln.schiff;
  mannschaft = Math.floor(mannschaft);
  if (mannschaft < r.mannschaftMindestens) return 'fehler.zuWenigMannschaft';
  if (mannschaft > r.mannschaftHoechstens) return 'fehler.zuVielMannschaft';
  if (mannschaft > Math.floor(st.krieger)) return 'fehler.zuWenigKrieger';
  const dauer = fahrtDauer(d, st, zielId);
  if (o.art === 'ziel') {
    s.auftrag = { art: 'ueberfall', ziel: zielId, abfahrt: st.jetzt, ankunft: st.jetzt + dauer, dauer };
  } else if (o.art === 'handel') {
    silber = Math.floor(silber);
    if (silber <= 0) return 'fehler.keinSilberGewaehlt';
    if (silber > Math.floor(st.silber)) return 'fehler.zuWenigSilber';
    st.silber -= silber;
    s.auftrag = { art: 'handel', ziel: zielId, abfahrt: st.jetzt, ankunft: st.jetzt + dauer, dauer, silber };
  } else return 'fehler.keinZiel';
  st.krieger -= mannschaft;
  s.mannschaft = mannschaft;
  s.zustand = 'hinfahrt';
  st.fahrten++;
  return null;
}

export function kriegerAusruesten(d: Daten, st: Spielstand, anzahl: number): string | null {
  anzahl = Math.floor(anzahl);
  if (anzahl <= 0) return 'fehler.keineAnzahl';
  if (anzahl > Math.floor(st.leute)) return 'fehler.zuWenigLeute';
  const kosten = anzahl * d.regeln.wirtschaft.eisenProKrieger;
  if (kosten > st.eisen) return 'fehler.zuWenigEisen';
  st.eisen -= kosten;
  st.leute -= anzahl;
  st.krieger += anzahl;
  return null;
}

export function kannSchiffBauen(d: Daten, st: Spielstand): string | null {
  const r = d.regeln.schiff;
  if (st.schiffe.length >= r.hoechstensSchiffe) return 'fehler.genugSchiffe';
  if (st.silber < r.kosten.silber) return 'fehler.zuWenigSilber';
  if (st.eisen < r.kosten.eisen) return 'fehler.zuWenigEisen';
  if (st.leute < r.kosten.leute) return 'fehler.zuWenigLeute';
  return null;
}

export function schiffBauen(d: Daten, st: Spielstand): string | null {
  const grund = kannSchiffBauen(d, st);
  if (grund) return grund;
  const r = d.regeln.schiff;
  st.silber -= r.kosten.silber;
  st.eisen -= r.kosten.eisen;
  st.leute -= r.kosten.leute;
  const namen = d.volk.schiffsnamen;
  const s = leeresSchiff(st.naechsteSchiffNr, namen[(st.naechsteSchiffNr - 1) % namen.length], 'imBau');
  st.naechsteSchiffNr++;
  s.bauFertig = st.jetzt + r.bauzeitStunden * STUNDE;
  st.schiffe.push(s);
  return null;
}
