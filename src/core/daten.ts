// Alle Spielwerte kommen aus den Datendateien in src/data.
import orteDaten from '../data/orte.json';
import volkDaten from '../data/volk.json';
import regelDaten from '../data/regeln.json';

export type LatLon = [number, number];

export interface Beute { silber: number; nahrung: number; eisen: number }

export interface Ort {
  id: string;
  name: string;
  lage: LatLon;
  /** heimat: eigener Sitz, ort: Ziel, nachbar: anderes Volk (nur Handel), siedlung: freies Land */
  art: 'heimat' | 'ort' | 'nachbar' | 'siedlung';
  staerke?: number;
  verteidigung?: number;
  beute?: Beute;
  /** Silber pro Eisen. Fehlt der Wert, kann man dort nicht handeln. */
  handel?: number;
  /** Textschlüssel, wofür der Ort bekannt ist. */
  bekannt?: string;
  /** Waren: Faktor auf den Grundpreis (unter 1 billig, wird angeboten; über 1 gefragt). */
  waren?: Record<string, number>;
  /** Waren, die bei einem Überfall zu holen sind. */
  beuteWaren?: Record<string, number>;
  /** Wie die Verteidiger in der Schlacht aufgestellt sind */
  kampf?: 'kloster' | 'dorf' | 'stadt' | 'franken';
  /** Ein Fluss läuft über das Schlachtfeld */
  fluss?: boolean;
  /** Name links vom Ort statt rechts, wenn es sonst zu eng wird. */
  schild?: 'links';
  /** Nur bei Siedlungen: so viele Leute finden dort Platz. */
  platz?: number;
  /** Nur bei Siedlungen: so viele Siedler braucht es für den Anfang. */
  mindestSiedler?: number;
  /** Nur bei Siedlungen: Eisen pro Kopf und Stunde (Raseneisen). */
  eisenProKopf?: number;
}

export interface Daten {
  heimat: string;
  orte: Ort[];
  wege: Record<string, LatLon[]>;
  volk: typeof volkDaten;
  regeln: typeof regelDaten;
}

export const DATEN: Daten = {
  heimat: orteDaten.heimat,
  orte: orteDaten.orte as unknown as Ort[],
  wege: orteDaten.wege as unknown as Record<string, LatLon[]>,
  volk: volkDaten,
  regeln: regelDaten,
};

export function ort(d: Daten, id: string): Ort {
  const o = d.orte.find((x) => x.id === id);
  if (!o) throw new Error('Unbekannter Ort: ' + id);
  return o;
}

export function weg(d: Daten, zielId: string): LatLon[] {
  const w = d.wege[`${d.heimat}>${zielId}`];
  if (!w) throw new Error('Kein Weg nach ' + zielId);
  return w;
}
