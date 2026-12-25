// Waren, Preise und das Lager. Keine Anzeige, nur Rechnen.
// Preise hängen nur von Ort, Ware und Zeit ab (und davon, wie viel dort zuletzt gehandelt wurde),
// damit das Nachrechnen nach langer Abwesenheit dasselbe ergibt wie das Zuschauen.
import { type Daten, type Ort, ort } from './daten';
import warenDaten from '../data/waren.json';

export const WAREN = warenDaten.waren.map((w) => w.id);
export type MarktLage = Record<string, { wert: number; seit: number }>;

const TAG = 86_400_000;
const m = warenDaten.markt;

function zahl(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return (h >>> 0) / 4294967296;
}

export function istMarkt(o: Ort): boolean {
  return !!o.handel || !!o.waren;
}

export function basis(ware: string): number {
  const w = warenDaten.waren.find((x) => x.id === ware);
  if (!w) throw new Error('Unbekannte Ware: ' + ware);
  return w.basis;
}

/** Faktor des Ortes für die Ware. Eisen kommt aus dem alten Eisenpreis des Marktes. */
export function faktor(d: Daten, ortId: string, ware: string): number {
  const o = ort(d, ortId);
  if (ware === 'eisen' && o.handel) return o.handel / basis('eisen');
  return o.waren?.[ware] ?? 1;
}

/** Kann man die Ware dort kaufen? Nur wo sie herkommt (Faktor unter 1), Eisen auf jedem Eisenmarkt. */
export function wirdAngeboten(d: Daten, ortId: string, ware: string): boolean {
  if (ware === 'eisen') return !!ort(d, ortId).handel; // Eisen gibt es auf jedem Markt mit Eisenpreis
  return faktor(d, ortId, ware) < 1;
}

export function angebot(d: Daten, ortId: string): string[] {
  return WAREN.filter((w) => wirdAngeboten(d, ortId, w));
}

function schwankung(ortId: string, ware: string, zeit: number): number {
  if (ware === 'eisen') return 1; // Eisen hat feste Preise, wie bisher
  const periode = (m.periodeTageMin + zahl(ortId + ware) * (m.periodeTageMax - m.periodeTageMin)) * TAG;
  return 1 + m.schwankung * Math.sin((2 * Math.PI * zeit) / periode + zahl(ware + ortId) * 6.283);
}

function druck(lage: MarktLage, ortId: string, ware: string, zeit: number): number {
  const x = lage[ortId + '|' + ware];
  return x ? x.wert * 0.5 ** ((zeit - x.seit) / (m.druckHalbwertTage * TAG)) : 0;
}

function druckSetzen(lage: MarktLage, ortId: string, ware: string, zeit: number, plus: number): void {
  lage[ortId + '|' + ware] = { wert: druck(lage, ortId, ware, zeit) + plus, seit: zeit };
}

/** Mittelpreis ohne Auf- und Abschlag. */
export function preis(d: Daten, lage: MarktLage, ortId: string, ware: string, zeit: number): number {
  return basis(ware) * faktor(d, ortId, ware) * schwankung(ortId, ware, zeit) * Math.exp(druck(lage, ortId, ware, zeit));
}

export function kaufpreis(d: Daten, lage: MarktLage, ortId: string, ware: string, zeit: number): number {
  return preis(d, lage, ortId, ware, zeit) * (ware === 'eisen' ? 1 : m.aufschlagKauf);
}

export function verkaufspreis(d: Daten, lage: MarktLage, ortId: string, ware: string, zeit: number): number {
  return preis(d, lage, ortId, ware, zeit) * m.abschlagVerkauf;
}

/** Verkauft eine Menge. Viel auf einmal drückt den Preis. Gibt den Erlös in Silber zurück. */
export function verkaufen(d: Daten, lage: MarktLage, ortId: string, ware: string, menge: number, zeit: number): number {
  if (menge <= 0) return 0;
  const mitte = verkaufspreis(d, lage, ortId, ware, zeit) * Math.exp((-menge * m.druckProTeil) / 2);
  druckSetzen(lage, ortId, ware, zeit, -menge * m.druckProTeil);
  return Math.floor(menge * mitte);
}

/** Kauft so viel wie für das Silber und den Platz geht. Viel auf einmal treibt den Preis. */
export function kaufen(
  d: Daten, lage: MarktLage, ortId: string, ware: string, silber: number, platz: number, zeit: number,
): { menge: number; kosten: number } {
  const p = kaufpreis(d, lage, ortId, ware, zeit);
  const kosten = (n: number) => Math.ceil(n * p * Math.exp((n * m.druckProTeil) / 2));
  let lo = 0, hi = Math.max(0, Math.floor(platz));
  while (lo < hi) { const mi = Math.ceil((lo + hi) / 2); if (kosten(mi) <= silber) lo = mi; else hi = mi - 1; }
  if (lo > 0) druckSetzen(lage, ortId, ware, zeit, lo * m.druckProTeil);
  return { menge: lo, kosten: kosten(lo) };
}

/** Preis, den der kleine Markt in Lejre zahlt (ohne Fahrt, aber schlecht). */
export function lejrePreis(ware: string): number {
  return Math.floor(basis(ware) * m.lejreFaktor * 10) / 10;
}

export const LAGERPLATZ = warenDaten.lager.platz;

export function lagerBelegt(lager: Record<string, number>): number {
  return Object.values(lager).reduce((a, b) => a + b, 0);
}
