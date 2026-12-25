// Schutzgeld (Danegeld), Tribut und Winterlager. Nur Rechnen, keine Anzeige.
// Alle Zeitpunkte stehen vorher fest (Ankunft, Tribut-Ende), damit Nachrechnen
// in einem Sprung dasselbe ergibt wie viele kleine Schritte.
import werte from '../data/schutzgeld.json';
import { type Daten, ort } from './daten';
import { abstandKm } from './geo';
import { an } from './schalter';
import { aktuelleBeute, aktuelleWachsamkeit, erkunden, ladungVon, type Meldung, type Schiff, type Spielstand, verteidigung } from './regeln';

const STUNDE = 3_600_000;
const TAG = 24 * STUNDE;
export const SCHUTZGELD = werte.schutzgeld;
export const WINTERLAGER = werte.winterlager;

/** Ein Ort, der nach dem Schutzgeld noch eine Weile Tribut zahlt. */
export interface Tribut { proStunde: number; bis: number }

export type SchutzgeldMeldung =
  | { zeit: number; art: 'schutzgeld'; schiff: string; ziel: string; silber: number; tributProTag: number; tage: number }
  | { zeit: number; art: 'schutzgeldAbgelehnt'; schiff: string; ziel: string }
  | { zeit: number; art: 'tributEnde'; ziel: string; gebrochen: boolean };

// ---------- Schutzgeld ----------

export function schonBesiegt(st: Spielstand, zielId: string): boolean {
  return !!st.saga?.siegeIn.includes(zielId);
}

export function tributAktiv(st: Spielstand, zielId: string, zeit = st.jetzt): Tribut | null {
  const t = st.tribut?.[zielId];
  return t && t.bis > zeit ? t : null;
}

/** Kann man hier Schutzgeld fordern? Nur bei Orten, die man schon besiegt hat, oder mit genug Ruhm. */
export function schutzgeldMoeglich(d: Daten, st: Spielstand, zielId: string): boolean {
  if (!an('schutzgeld')) return false;
  if (ort(d, zielId).art !== 'ort' || st.besitz[zielId] || tributAktiv(st, zielId)) return false;
  return schonBesiegt(st, zielId) || st.ruhm >= SCHUTZGELD.ruhmMindestens;
}

/** Wie sehr die Mannschaft den Ort einschüchtert (1 = so stark wie die Verteidigung). */
export function druck(d: Daten, st: Spielstand, zielId: string, mannschaft: number, zeit = st.jetzt): number {
  const abwehr = verteidigung(d, st, zielId, zeit);
  const kraft = mannschaft * d.volk.kampfStaerke * (1 + st.ruhm * SCHUTZGELD.ruhmGewicht) * (schonBesiegt(st, zielId) ? SCHUTZGELD.besiegtFaktor : 1);
  return abwehr > 0 ? kraft / abwehr : 99;
}

/** Wahrscheinlichkeit 0..1, dass der Ort zahlt. */
export function zahlChance(d: Daten, st: Spielstand, zielId: string, mannschaft: number, zeit = st.jetzt): number {
  const p = druck(d, st, zielId, mannschaft, zeit);
  return Math.max(0, Math.min(1, (p - SCHUTZGELD.druckAb) / (SCHUTZGELD.druckSicher - SCHUTZGELD.druckAb)));
}

/** Silber, das der Ort jetzt zahlen würde (ohne Rücksicht auf den Laderaum). */
export function schutzgeldSumme(d: Daten, st: Spielstand, zielId: string, zeit = st.jetzt): number {
  return Math.floor((ort(d, zielId).beute?.silber ?? 0) * aktuelleBeute(d, st, zielId, zeit) * SCHUTZGELD.zahlungAnteil);
}

export function tributProTag(d: Daten, zielId: string): number {
  return (ort(d, zielId).beute?.silber ?? 0) * SCHUTZGELD.tributAnteilProTag;
}

/** Das Schiff ist angekommen und fordert Schutzgeld. wurf: Zufallszahl 0..1 aus wuerfeln(st). */
export function schutzgeldFordern(d: Daten, st: Spielstand, s: Schiff, neu: Meldung[], wurf: number): void {
  const a = s.auftrag!;
  const zeit = a.ankunft;
  const z = st.ziele[a.ziel];
  const beuteAnteil = aktuelleBeute(d, st, a.ziel, zeit);
  const wache = aktuelleWachsamkeit(d, st, a.ziel, zeit);
  if (wurf < zahlChance(d, st, a.ziel, s.mannschaft, zeit)) {
    const silber = Math.min(ladungVon(d, s, st), schutzgeldSumme(d, st, a.ziel, zeit));
    s.ladung = { silber, nahrung: 0, eisen: 0 };
    s.waren = {};
    z.anteil = Math.max(0, beuteAnteil * (1 - SCHUTZGELD.anteilWeg));
    z.wachsamkeit = wache + d.regeln.pluendern.wachsamkeitProUeberfall * SCHUTZGELD.wachsamkeitFaktor;
    z.seit = zeit;
    const proTag = tributProTag(d, a.ziel);
    st.tribut ??= {};
    st.tribut[a.ziel] = { proStunde: proTag / 24, bis: zeit + SCHUTZGELD.tributTage * TAG };
    st.ruhm += (ort(d, a.ziel).staerke ?? 1) * SCHUTZGELD.ruhmProStaerke;
    neu.push({ zeit, art: 'schutzgeld', schiff: s.name, ziel: a.ziel, silber, tributProTag: Math.round(proTag), tage: SCHUTZGELD.tributTage });
  } else {
    st.ruhm = Math.max(0, st.ruhm + SCHUTZGELD.ruhmBeiWeigerung);
    neu.push({ zeit, art: 'schutzgeldAbgelehnt', schiff: s.name, ziel: a.ziel });
  }
  // Man hat die Verteidiger gesehen
  erkunden(d, st, a.ziel, zeit);
  s.zustand = 'heimfahrt';
  s.heimkehr = a.ankunft + a.dauer;
}

/** Silber aus Tributen im Zeitraum von..bis (gleichmäßig, daher schrittunabhängig). */
export function tributImZeitraum(st: Spielstand, von: number, bis: number): number {
  let silber = 0;
  for (const t of Object.values(st.tribut ?? {})) silber += t.proStunde * (Math.max(0, Math.min(bis, t.bis) - von) / STUNDE);
  return silber;
}

/** Zeitpunkt, an dem der nächste Tribut endet (für das Vorspulen). */
export function naechstesTributEnde(st: Spielstand): number {
  return Math.min(Infinity, ...Object.values(st.tribut ?? {}).map((t) => t.bis));
}

/** Abgelaufene Tribute austragen und melden. */
export function tributeBeenden(st: Spielstand, neu: Meldung[]): void {
  for (const id of Object.keys(st.tribut ?? {}).sort()) {
    const t = st.tribut![id];
    if (t.bis > st.jetzt) continue;
    neu.push({ zeit: t.bis, art: 'tributEnde', ziel: id, gebrochen: false });
    delete st.tribut![id];
  }
}

/** Wer einen zahlenden Ort überfällt, bekommt von dort keinen Tribut mehr. */
export function tributBrechen(st: Spielstand, zielId: string, zeit: number, neu: Meldung[]): void {
  const t = st.tribut?.[zielId];
  if (!t) return;
  if (t.bis > zeit) neu.push({ zeit, art: 'tributEnde', ziel: zielId, gebrochen: true });
  delete st.tribut![zielId];
}

// ---------- Winterlager ----------
// Ein eigener Ort oder eine Siedlung dient als Winterlager. Die Mannschaften überwintern dort
// und sind im Frühjahr gleich vor Ort: Fahrten zu Zielen in der Nähe dauern kürzer.

/** Warum dieser Ort kein Winterlager sein kann (Textschlüssel), oder null. */
export function kannWinterlager(d: Daten, st: Spielstand, id: string): string | null {
  if (!an('winterlager')) return 'fehler.keinWinterlager';
  if (st.besitz[id]) return null;
  const sd = st.siedlungen[id];
  if (sd && sd.leute >= WINTERLAGER.siedlungMindestLeute) return null;
  return 'fehler.keinWinterlager';
}

/** Das gerade gültige Winterlager (verlorene Orte zählen nicht). */
export function winterlager(d: Daten, st: Spielstand): string | null {
  const id = st.winterlager;
  return id && !kannWinterlager(d, st, id) ? id : null;
}

/** Winterlager wählen (oder mit null aufgeben). */
export function winterlagerSetzen(d: Daten, st: Spielstand, id: string | null): string | null {
  if (id === null) { st.winterlager = null; return null; }
  const grund = kannWinterlager(d, st, id);
  if (grund) return grund;
  st.winterlager = id;
  return null;
}

/** Liegt das Ziel nahe genug am Winterlager? */
export function naheWinterlager(d: Daten, st: Spielstand, zielId: string): string | null {
  const id = winterlager(d, st);
  if (!id || id === zielId) return null;
  return abstandKm(ort(d, id).lage, ort(d, zielId).lage) <= WINTERLAGER.reichweiteKm ? id : null;
}

/** Faktor auf die Fahrtdauer (1 = normal). */
export function fahrtFaktor(d: Daten, st: Spielstand, zielId: string): number {
  return naheWinterlager(d, st, zielId) ? WINTERLAGER.dauerFaktor : 1;
}
