// Wofür man Silber ausgeben kann: Schiffsarten, Befestigung eroberter Orte, Gefolgsleute.
// Keine Anzeige, nur Rechnen. Jede Neuerung hat einen eigenen Schalter (schalter.json).
import type { Daten } from './daten';
import { an } from './schalter';
import { bevoelkerung, type Besitz, type Schiff, type Spielstand } from './regeln';

const TAG = 86_400_000;

// ---------- Schiffsarten ----------

export type Schiffsart = 'karve' | 'knorr' | 'drache';
export const SCHIFFSARTEN: Schiffsart[] = ['karve', 'knorr', 'drache'];

export interface ArtWerte { mannschaft: number; ladung: number; siedler: number; kosten: { silber: number; eisen: number; leute: number }; bauzeitStunden: number }

/** Werte einer Schiffsart. Die Karve ist das gewöhnliche Schiff von Anfang an. */
export function artWerte(d: Daten, art: Schiffsart = 'karve'): ArtWerte {
  const r = d.regeln;
  if (art === 'karve' || !an('schiffsarten')) {
    return { mannschaft: r.schiff.mannschaftHoechstens, ladung: r.schiff.ladung, siedler: r.siedeln.siedlerProSchiff, kosten: r.schiff.kosten, bauzeitStunden: r.schiff.bauzeitStunden };
  }
  return r.schiffsarten[art];
}

export function schiffWerte(d: Daten, s: Schiff | undefined): ArtWerte {
  return artWerte(d, s?.art ?? 'karve');
}

/** Wie viele Männer passen auf diese Schiffe zusammen? */
export function platzFuerMann(d: Daten, st: Spielstand, ids: number[]): number {
  return ids.reduce((a, id) => a + schiffWerte(d, st.schiffe.find((x) => x.id === id)).mannschaft, 0);
}

/** Ladung der ganzen Flotte (führendes Schiff und Verband) */
export function platzFuerLadung(d: Daten, st: Spielstand, s: Schiff): number {
  return [s.id, ...(s.verband ?? [])].reduce((a, id) => a + schiffWerte(d, st.schiffe.find((x) => x.id === id) ?? s).ladung, 0);
}

// ---------- Befestigung ----------

export function befestigungKosten(d: Daten, staerke: number): { silber: number; eisen: number } {
  const b = d.regeln.befestigung;
  return { silber: b.silberProStaerke * staerke, eisen: b.eisenProStaerke * staerke };
}

/** Schützt der Wall den Ort zu diesem Zeitpunkt schon? */
export function wallSteht(b: Besitz, zeit: number): boolean {
  return an('befestigung') && b.wall !== undefined && b.wall <= zeit;
}

/** Wie gut die Garnison hinter ihren Mauern kämpft */
export function mauerFaktor(d: Daten, b: Besitz | undefined, zeit: number): number {
  return b && wallSteht(b, zeit) ? d.regeln.befestigung.mauerFaktor : d.regeln.staedte.mauerFaktor;
}

export function kannBefestigen(d: Daten, st: Spielstand, zielId: string, staerke: number): string | null {
  const b = st.besitz[zielId];
  if (!an('befestigung') || !b) return 'fehler.keinZiel';
  if (b.wall !== undefined) return 'fehler.schonBefestigt';
  const k = befestigungKosten(d, staerke);
  if (st.silber < k.silber) return 'fehler.zuWenigSilber';
  if (st.eisen < k.eisen) return 'fehler.zuWenigEisen';
  return null;
}

/** Einmal je Ort: Wall und Palisade bauen. Steht nach der Bauzeit. */
export function befestigen(d: Daten, st: Spielstand, zielId: string, staerke: number): string | null {
  const grund = kannBefestigen(d, st, zielId, staerke);
  if (grund) return grund;
  const k = befestigungKosten(d, staerke);
  st.silber -= k.silber;
  st.eisen -= k.eisen;
  st.besitz[zielId].wall = st.jetzt + d.regeln.befestigung.bauzeitStunden * 3_600_000;
  return null;
}

// ---------- Gefolgsleute ----------

export interface GefolgeStand { frei: number; seit: number }

/** Wie viele Gefolgsleute gerade auf einen Platz in der Halle warten */
export function gefolgeWartend(d: Daten, st: Spielstand, zeit = st.jetzt): number {
  const g = d.regeln.gefolge;
  const s = st.gefolge ?? { frei: g.hoechstensWartend, seit: zeit };
  return Math.floor(Math.min(g.hoechstensWartend, s.frei + ((zeit - s.seit) / TAG) * g.nachschubProTag));
}

/** So viele kann man jetzt anwerben (Wartende, Silber, Platz bis zur Obergrenze der Leute) */
export function gefolgeMoeglich(d: Daten, st: Spielstand): number {
  if (!an('gefolge')) return 0;
  const platz = Math.floor(d.regeln.wirtschaft.hoechstensLeute - bevoelkerung(st));
  return Math.max(0, Math.min(gefolgeWartend(d, st), Math.floor(st.silber / d.regeln.gefolge.silberProMann), platz));
}

export function gefolgeAnwerben(d: Daten, st: Spielstand, anzahl: number): string | null {
  anzahl = Math.floor(anzahl);
  if (!an('gefolge')) return 'fehler.keinZiel';
  if (anzahl <= 0) return 'fehler.keineAnzahl';
  if (anzahl > gefolgeWartend(d, st)) return 'fehler.gefolgeKeine';
  if (anzahl * d.regeln.gefolge.silberProMann > st.silber) return 'fehler.zuWenigSilber';
  if (bevoelkerung(st) + anzahl > d.regeln.wirtschaft.hoechstensLeute) return 'fehler.gefolgeKeinPlatz';
  st.gefolge = { frei: gefolgeWartend(d, st) - anzahl, seit: st.jetzt };
  st.silber -= anzahl * d.regeln.gefolge.silberProMann;
  st.krieger += anzahl;
  return null;
}
