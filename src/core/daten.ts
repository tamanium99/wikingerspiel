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
  /** Nur bei Lejre: Handelswerte, wenn ein anderes Volk spielt */
  alsNachbar?: { handel: number; waren: Record<string, number> };
}

export type Volk = (typeof volkDaten.voelker)[number];

export interface Daten {
  heimat: string;
  orte: Ort[];
  wege: Record<string, LatLon[]>;
  volk: Volk;
  regeln: typeof regelDaten;
}

export const VOELKER: Volk[] = volkDaten.voelker;

/** Die Spieldaten für ein Volk: dessen Sitz ist die Heimat, die anderen beiden Sitze sind Nachbarn. */
export function datenFuer(volkId: string): Daten {
  const volk = VOELKER.find((v) => v.id === volkId) ?? VOELKER.find((v) => v.id === volkDaten.standard)!;
  const sitze = new Set(VOELKER.map((v) => v.heimat));
  // Ein gemeinsamer Faktor für Silber und Waren aller Orte (Gleichgewicht), das Verhältnis der Orte bleibt.
  // Eisen und Nahrung bleiben, die braucht man für Krieger und Leute.
  const faktor = regelDaten.pluendern.beuteFaktor ?? 1;
  const mal = (n: number) => (n > 0 ? Math.max(1, Math.round(n * faktor)) : n);
  const orte = (orteDaten.orte as unknown as Ort[]).map((roh): Ort => {
    if (!roh.beute || faktor === 1) return roh;
    return { ...roh, beute: { ...roh.beute, silber: mal(roh.beute.silber) },
      beuteWaren: roh.beuteWaren && Object.fromEntries(Object.entries(roh.beuteWaren).map(([w, n]) => [w, mal(n)])) };
  }).map((o): Ort => {
    if (o.id === volk.heimat) return { id: o.id, name: o.name, lage: o.lage, art: 'heimat' };
    if (!sitze.has(o.id) || o.art !== 'heimat') return o;
    return { ...o, art: 'nachbar', bekannt: 'bekannt.nachbar', handel: o.alsNachbar!.handel, waren: o.alsNachbar!.waren };
  });
  return { heimat: volk.heimat, orte, wege: orteDaten.wege as unknown as Record<string, LatLon[]>, volk, regeln: regelDaten };
}

export const DATEN: Daten = datenFuer(volkDaten.standard);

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
