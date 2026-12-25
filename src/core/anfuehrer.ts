// Anführer: ein Schiff (bei einer Flotte das führende) kann einen Anführer haben.
// Er hat einen altnordischen Namen, einen Beinamen, eine Eigenschaft und sammelt Erfahrung.
// Keine Anzeige, nur Rechnen. Bewerber kommen aus einem eigenen Zufall (gleiche Art wie
// wuerfeln in regeln.ts, aber eigener Zähler), damit die übrigen Würfe des Spiels gleich bleiben.
import daten from '../data/anfuehrer.json';
import { an } from './schalter';
import type { Meldung, Schiff, Spielstand } from './regeln';
import { titelVorteil } from './titel';

const TAG = 86_400_000;

export type Eigenschaft = keyof typeof daten.eigenschaften;
export const EIGENSCHAFTEN = Object.keys(daten.eigenschaften) as Eigenschaft[];
export type Wirkung = 'fahrt' | 'kraft' | 'verluste' | 'preis';

export interface Anfuehrer {
  id: number;
  name: string;
  /** Schlüssel des Beinamens (Text in de.json unter beiname.*) */
  beiname: string;
  eigenschaft: Eigenschaft;
  erfahrung: number;
  /** Auf diesem Schiff unterwegs (fehlt: daheim) */
  schiff?: number;
}

export interface AnfuehrerStand {
  liste: Anfuehrer[];
  bewerber: Anfuehrer[];
  /** Dann kommen neue Bewerber */
  erneuern: number;
  /** Eigener Würfelzähler */
  wuerfe: number;
  naechsteId: number;
}

export const ANFUEHRER_DATEN = daten;

function zufall(st: Spielstand, a: AnfuehrerStand): number {
  let t = ((st.seed ^ 0x5a17c0de) + a.wuerfe++ * 0x6d2b79f5) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export function stufe(a: Anfuehrer): number {
  let s = 1;
  daten.stufen.forEach((grenze, i) => { if (a.erfahrung >= grenze) s = i + 1; });
  return s;
}

/** Erfahrung bis zur nächsten Stufe (null: höchste Stufe) */
export function naechsteStufeBei(a: Anfuehrer): number | null {
  return daten.stufen[stufe(a)] ?? null;
}

export function anwerbKosten(a: Anfuehrer): number {
  return daten.kosten.silber + daten.kosten.proStufe * (stufe(a) - 1);
}

function neuerBewerber(st: Spielstand, a: AnfuehrerStand): Anfuehrer {
  const w = () => zufall(st, a);
  const name = daten.namen[Math.floor(w() * daten.namen.length)];
  const beiname = daten.beinamen[Math.floor(w() * daten.beinamen.length)];
  const eigenschaft = EIGENSCHAFTEN[Math.floor(w() * EIGENSCHAFTEN.length)];
  const x = w();
  const b = daten.bewerber;
  const s = x < b.stufeDrei ? 3 : x < b.stufeDrei + b.stufeZwei ? 2 : 1;
  return { id: a.naechsteId++, name, beiname, eigenschaft, erfahrung: daten.stufen[s - 1] };
}

function bewerberErneuern(st: Spielstand, a: AnfuehrerStand): void {
  a.bewerber = [];
  for (let i = 0; i < daten.bewerber.anzahl; i++) a.bewerber.push(neuerBewerber(st, a));
}

/** Für neue und alte Spielstände: Anführer-Teil anlegen. */
export function anfuehrerErgaenzen(st: Spielstand): void {
  if (!an('anfuehrer') || st.anfuehrer) return;
  const a: AnfuehrerStand = { liste: [], bewerber: [], erneuern: st.jetzt + daten.bewerber.erneuernTage * TAG, wuerfe: 0, naechsteId: 1 };
  bewerberErneuern(st, a);
  st.anfuehrer = a;
}

/** Neue Bewerber, wenn die Zeit um ist. Hängt nur von der Zeit ab, nicht davon, wann nachgesehen wird. */
export function anfuehrerWeiter(st: Spielstand): void {
  const a = st.anfuehrer;
  if (!an('anfuehrer') || !a) return;
  if (a.erneuern > st.jetzt) return;
  const abstand = daten.bewerber.erneuernTage * TAG;
  const runden = Math.floor((st.jetzt - a.erneuern) / abstand) + 1;
  // Nach langer Abwesenheit nicht hundertmal würfeln: nur die letzte Runde zählt, der Zähler läuft trotzdem gleich weiter.
  a.wuerfe += (runden - 1) * daten.bewerber.anzahl * 4;
  a.naechsteId += (runden - 1) * daten.bewerber.anzahl;
  bewerberErneuern(st, a);
  a.erneuern += runden * abstand;
}

export function hoechstensAnfuehrer(st: Spielstand): number {
  return st.schiffe.length + titelVorteil(st).anfuehrer;
}

/** Einen Bewerber anwerben. Danach kommen drei neue. */
export function anwerben(st: Spielstand, bewerberId: number): string | null {
  const a = st.anfuehrer;
  if (!an('anfuehrer') || !a) return 'fehler.keinAnfuehrer';
  const b = a.bewerber.find((x) => x.id === bewerberId);
  if (!b) return 'fehler.keinAnfuehrer';
  if (a.liste.length >= hoechstensAnfuehrer(st)) return 'fehler.genugAnfuehrer';
  const kosten = anwerbKosten(b);
  if (st.silber < kosten) return 'fehler.zuWenigSilber';
  st.silber -= kosten;
  a.liste.push(b);
  bewerberErneuern(st, a);
  a.erneuern = st.jetzt + daten.bewerber.erneuernTage * TAG;
  return null;
}

/** Einen eigenen Anführer entlassen (nur wenn er daheim ist). */
export function entlassen(st: Spielstand, id: number): string | null {
  const a = st.anfuehrer;
  const x = a?.liste.find((y) => y.id === id);
  if (!a || !x || x.schiff !== undefined) return 'fehler.keinAnfuehrer';
  a.liste = a.liste.filter((y) => y.id !== id);
  return null;
}

/** Anführer, die daheim sind und mitfahren können */
export function freieAnfuehrer(st: Spielstand): Anfuehrer[] {
  if (!an('anfuehrer')) return [];
  return (st.anfuehrer?.liste ?? []).filter((x) => x.schiff === undefined);
}

export function anfuehrerVon(st: Spielstand, schiffId: number): Anfuehrer | undefined {
  if (!an('anfuehrer')) return undefined;
  return st.anfuehrer?.liste.find((x) => x.schiff === schiffId);
}

export function anfuehrerNach(st: Spielstand, id: number | undefined): Anfuehrer | undefined {
  if (!an('anfuehrer') || id === undefined) return undefined;
  return st.anfuehrer?.liste.find((x) => x.id === id);
}

/** Wirkung eines Anführers als Faktor (1 = keine Wirkung). */
export function wirkung(a: Anfuehrer | undefined, art: Wirkung): number {
  if (!a || !an('anfuehrer')) return 1;
  const e = daten.eigenschaften[a.eigenschaft] as Partial<Record<Wirkung, { start: number; proStufe: number }>>;
  const w = e[art];
  return w ? w.start + w.proStufe * (stufe(a) - 1) : 1;
}

/** Faktor für das Schiff (den Anführer an Bord). */
export function schiffFaktor(st: Spielstand, s: Schiff, art: Wirkung): number {
  return wirkung(anfuehrerVon(st, s.id), art);
}

/** Erfährt der Anführer die Verteidigung schon bei der Ankunft? */
export function erkundetBeiAnkunft(st: Spielstand, s: Schiff): boolean {
  const a = anfuehrerVon(st, s.id);
  return !!a && !!(daten.eigenschaften[a.eigenschaft] as { erkunden?: boolean }).erkunden;
}

/** Anführer geht an Bord (beim Losfahren). */
export function anBord(st: Spielstand, anfuehrerId: number | undefined, schiffId: number): string | null {
  if (anfuehrerId === undefined || !an('anfuehrer')) return null;
  const a = anfuehrerNach(st, anfuehrerId);
  if (!a || a.schiff !== undefined) return 'fehler.anfuehrerNichtDa';
  a.schiff = schiffId;
  return null;
}

/** Wieder daheim: Erfahrung gutschreiben. */
export function anfuehrerHeim(st: Spielstand, s: Schiff, sieg: boolean, zeit: number, neu: Meldung[]): void {
  const a = anfuehrerVon(st, s.id);
  if (!a) return;
  const e = daten.erfahrung as Record<string, number>;
  const vorher = stufe(a);
  a.erfahrung += (e[s.auftrag?.art ?? ''] ?? 0) + (sieg ? e.sieg : 0);
  delete a.schiff;
  if (stufe(a) > vorher) neu.push({ zeit, art: 'anfuehrerStufe', name: anfuehrerName(a), stufe: stufe(a) });
}

/** Schiffe verloren: wer an Bord war, ist tot. */
export function anfuehrerVerloren(st: Spielstand, schiffIds: number[], zeit: number, neu: Meldung[]): void {
  const a = st.anfuehrer;
  if (!a || !an('anfuehrer')) return;
  for (const x of a.liste.filter((y) => y.schiff !== undefined && schiffIds.includes(y.schiff))) {
    neu.push({ zeit, art: 'anfuehrerTot', name: anfuehrerName(x) });
  }
  a.liste = a.liste.filter((y) => y.schiff === undefined || !schiffIds.includes(y.schiff));
}

/** Name ohne Beiname-Text (der Beiname kommt in der Anzeige dazu). Für Meldungen: "Name|beiname". */
export function anfuehrerName(a: Anfuehrer): string {
  return `${a.name}|${a.beiname}`;
}
