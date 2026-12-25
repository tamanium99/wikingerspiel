// Die Spielregeln. Hier gibt es keine Anzeige, nur Rechnen.
// Alles hängt nur vom Spielstand und der Spielzeit ab, damit das Nachrechnen
// nach langer Abwesenheit genau dasselbe ergibt wie das Zuschauen.
import { type Beute, type Daten, ort, VOELKER, weg } from './daten';
import { weglaengeKm } from './geo';
import laenderDaten from '../data/laender.json';
import regelnRoh from '../data/regeln.json';
import { an } from './schalter';
import { fahrtFaktor, naechstesTributEnde, schutzgeldFordern, schutzgeldMoeglich, type SchutzgeldMeldung, type Tribut, tributBrechen, tributeBeenden, tributImZeitraum } from './schutzgeld';
import { leereSaga, sagaPruefen, type SagaStand, sagaZaehlen } from './saga';
import { anBord, anfuehrerErgaenzen, anfuehrerHeim, anfuehrerNach, type AnfuehrerStand, anfuehrerVerloren, anfuehrerWeiter, erkundetBeiAnkunft, schiffFaktor, wirkung } from './anfuehrer';
import { titelPruefen, titelVorteil } from './titel';
import { type EreignisMeldung, ereignisseErgaenzen, type EreignisStand, ereignissePruefen, ereignisZeit, imFrieden } from './ereignisse';
import { artWerte, type GefolgeStand, mauerFaktor, platzFuerLadung, platzFuerMann, type Schiffsart } from './ausbau';
import { istMarkt, kaufen, LAGERPLATZ, wirdAngeboten, lagerBelegt, lejrePreis, type MarktLage, verkaufen } from './handel';

const STUNDE = 3_600_000;
const TAG = 24 * STUNDE;
const SCHRITT = 10 * 60_000; // höchstens 10 Minuten am Stück rechnen

export type Auftrag =
  | { art: 'ueberfall' | 'kundschaft' | 'schutzgeld'; ziel: string; abfahrt: number; ankunft: number; dauer: number; /** Schlacht selbst führen: Schiff wartet am Ziel */ selbst?: boolean;
      /** Ort nach dem Sieg einnehmen und so viele Männer als Garnison lassen */ garnison?: number }
  | { art: 'verstaerken'; ziel: string; abfahrt: number; ankunft: number; dauer: number }
  | { art: 'handel'; ziel: string; abfahrt: number; ankunft: number; dauer: number; silber: number;
      /** Waren aus dem Lager, die dort verkauft werden */ verkaufen: Record<string, number>;
      /** Ware, die dort für das Silber gekauft wird (oder keine) */ kaufen: string | null }
  | { art: 'siedeln'; ziel: string; abfahrt: number; ankunft: number; dauer: number; siedler: number };

export interface Schiff {
  id: number;
  name: string;
  zustand: 'daheim' | 'hinfahrt' | 'wartet' | 'heimfahrt' | 'imBau' | 'verband';
  /** Schiffe, die mit diesem Schiff als Flotte fahren (nur beim führenden Schiff) */
  verband?: number[];
  mannschaft: number;
  auftrag: Auftrag | null;
  heimkehr: number; // nur bei heimfahrt
  ladung: Beute;
  /** Waren an Bord (Pelze, Wein …), Eisen zählt zur Ladung oben */
  waren: Record<string, number>;
  bauFertig: number; // nur bei imBau
  /** Schiffsart (fehlt: Karve, das gewöhnliche Schiff) */
  art?: Schiffsart;
}

export interface ZielZustand {
  anteil: number; // wie viel Beute zum Zeitpunkt "seit" da war (0..1)
  wachsamkeit: number; // zum Zeitpunkt "seit"
  seit: number;
  /** Was man zuletzt über die Verteidigung weiß, und wann man es erfahren hat. */
  wissen: { schaetzung: Exclude<Schaetzung, 'unbekannt'>; zeit: number } | null;
  /** Bis dahin handelt der Ort nicht mit dir, weil du ihn überfallen hast. */
  handelsSperreBis: number;
}

export type Meldung =
  | { zeit: number; art: 'sieg'; schiff: string; ziel: string; verluste: number; beute: Beute; waren: Record<string, number>; /** versteckter Schatz beim ersten Sieg (in beute.silber enthalten) */ schatz?: number }
  | { zeit: number; art: 'knapp'; schiff: string; ziel: string; verluste: number; ueberlebende: number }
  | { zeit: number; art: 'totalverlust'; schiff: string; ziel: string; mannschaft: number }
  | { zeit: number; art: 'handel'; schiff: string; ziel: string; verkauft: Record<string, number>; erloes: number; gekauft: { ware: string; menge: number; kosten: number } | null }
  | { zeit: number; art: 'handelAbgelehnt'; schiff: string; ziel: string; silber: number }
  | { zeit: number; art: 'kundschaft'; schiff: string; ziel: string; schaetzung: Exclude<Schaetzung, 'unbekannt'> }
  | { zeit: number; art: 'heimkehr'; schiff: string; mannschaft: number; ladung: Beute; waren: Record<string, number>; verkauftDaheim: number }
  | { zeit: number; art: 'schiffFertig'; schiff: string }
  | { zeit: number; art: 'bereit'; schiff: string; ziel: string }
  | { zeit: number; art: 'eingenommen'; ziel: string; garnison: number }
  | { zeit: number; art: 'zuWenigFuerGarnison'; ziel: string }
  | { zeit: number; art: 'verstaerkt'; schiff: string; ziel: string; mann: number }
  | { zeit: number; art: 'angriff'; ziel: string; angreifer: number; ausgang: 'gehalten' | 'zurueckgeschlagen' | 'verloren' | 'aufgegeben'; verluste: number; heim: number; beute: number }
  | { zeit: number; art: 'abgebrochen'; schiff: string; ziel: string }
  | { zeit: number; art: 'siedlung'; schiff: string; ziel: string; siedler: number; neu: boolean }
  | { zeit: number; art: 'saga'; aufgabe: string; silber: number }
  | { zeit: number; art: 'rivale'; volk: string; ziel: string }
  | { zeit: number; art: 'land'; land: string }
  | { zeit: number; art: 'warnung'; ziel: string; stunden: number }
  | EreignisMeldung
  | { zeit: number; art: 'anfuehrerTot'; name: string }
  | { zeit: number; art: 'anfuehrerStufe'; name: string; stufe: number }
  | { zeit: number; art: 'titel'; rang: number; silber: number }
  | { zeit: number; art: 'reichsieg' }
  | SchutzgeldMeldung;

export interface Land { id: string; name: string; orte: string[] }
export const LAENDER: Land[] = laenderDaten.laender;

/** Länder, deren wichtigste Städte man alle hält */
export function beherrschteLaender(st: Spielstand): Land[] {
  return LAENDER.filter((l) => l.orte.every((id) => st.besitz[id]));
}

/** Ein anderes Volk, das der Computer steuert: es fährt selbst auf Raubzug. */
export interface Rivale { naechste: number; fahrten: number }

export type Schwerpunkt = 'landwirtschaft' | 'eisen' | 'handel' | 'werft';
export type Plan = 'halten' | 'ausfallen' | 'aufgeben';

/** Ein eingenommener Ort mit Garnison. */
export interface Besitz {
  garnison: number;
  schwerpunkt: Schwerpunkt;
  plan: Plan;
  /** Ab diesem Anteil Verluste zieht sich die Garnison zurück (0..1) */
  verlustgrenze: number;
  naechsterAngriff: number;
  /** Späher haben den nächsten Angriff schon gemeldet */
  gewarnt?: boolean;
  /** Ab diesem Zeitpunkt steht der Wall (einmal je Ort) */
  wall?: number;
}

/** Eine eigene Siedlung auf freiem Land (Färöer, Island, Dublin). */
export interface Siedlung { leute: number }

export interface Spielstand {
  version: 2;
  /** Welches Volk man spielt (fehlt bei alten Ständen: Dänen) */
  volk?: string;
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
  siedlungen: Record<string, Siedlung>;
  /** Eingenommene Orte */
  besitz: Record<string, Besitz>;
  /** Wie bekannt der Häuptling ist. Lockt freiwillige Krieger an. */
  ruhm: number;
  /** Waren im Lager in Lejre */
  lager: Record<string, number>;
  /** Wie stark zuletzt an den Märkten gekauft und verkauft wurde */
  markt: MarktLage;
  fahrten: number;
  /** Taten der Saga */
  saga?: SagaStand;
  /** Die anderen beiden Völker */
  rivalen?: Record<string, Rivale>;
  /** Ereignisse mit Entscheidungen (offene Entscheidung, nächster Zeitpunkt) */
  ereignisse?: EreignisStand;
  /** Eigene Anführer und Bewerber */
  anfuehrer?: AnfuehrerStand;
  /** Erreichter Titel (0 = Häuptling) */
  titel?: number;
  /** Orte, die nach dem Schutzgeld eine Weile Tribut zahlen */
  tribut?: Record<string, Tribut>;
  /** Eigener Ort oder Siedlung, in der die Mannschaften überwintern */
  winterlager?: string | null;
  /** Gefolgsleute, die auf Anwerbung warten */
  gefolge?: GefolgeStand;
  /** Der erste Sieg mit verstecktem Schatz ist schon gewesen */
  ersteBeute?: boolean;
  /** Wann das Spiel begann (bei alten Ständen: geschätzt) */
  beginn?: number;
  /** Das große Ziel ist erreicht (Titel aus titel.json „ziel“) */
  reichsieg?: ReichSieg;
  naechsteSchiffNr: number;
  meldungen: Meldung[];
}

/** Was beim Erreichen des großen Ziels festgehalten wird */
export interface ReichSieg { zeit: number; dauer: number; siege: number; saga: number; besitz: number; laender: string[]; volk: number; schiffe: number; gesehen?: boolean }

export function neuesSpiel(d: Daten, jetzt: number, seed = Math.floor(Math.random() * 2 ** 31)): Spielstand {
  const s = d.volk.start;
  const st: Spielstand = {
    version: 2, volk: d.volk.id, seed, wuerfe: 0, jetzt, beginn: jetzt,
    leute: s.leute, krieger: s.krieger, nahrung: s.nahrung, eisen: s.eisen, silber: s.silber,
    schiffe: [leeresSchiff(1, d.volk.schiffsnamen[0], 'daheim')],
    ziele: {}, siedlungen: {}, besitz: {}, ruhm: 0, lager: {}, markt: {}, fahrten: 0, naechsteSchiffNr: 2, meldungen: [],
  };
  return ergaenzen(d, st);
}

/** Ergänzt einen älteren Spielstand um neue Orte und Siedlungen, damit er weiterläuft. */
export function ergaenzen(d: Daten, st: Spielstand): Spielstand {
  st.siedlungen ??= {};
  st.besitz ??= {};
  st.ruhm ??= 0;
  st.saga ??= leereSaga();
  st.ersteBeute ??= st.saga.siege > 0;
  st.beginn ??= Math.min(st.jetzt, ...st.meldungen.map((m) => m.zeit));
  st.rivalen ??= {};
  if (an('rivalen')) for (const v of VOELKER) if (v.id !== d.volk.id) st.rivalen[v.id] ??= { naechste: st.jetzt + d.regeln.rivalen.ersteFahrtNachTagen * TAG, fahrten: 0 };
  st.lager ??= {};
  st.markt ??= {};
  ereignisseErgaenzen(st);
  st.titel ??= 0;
  anfuehrerErgaenzen(st);
  for (const s of st.schiffe) {
    s.waren ??= {};
    if (s.auftrag?.art === 'handel') { s.auftrag.verkaufen ??= {}; s.auftrag.kaufen ??= 'eisen'; }
  }
  for (const o of d.orte) {
    if ((o.art === 'ort' || o.art === 'nachbar') && !st.ziele[o.id]) {
      st.ziele[o.id] = { anteil: 1, wachsamkeit: 0, seit: st.jetzt, wissen: null, handelsSperreBis: 0 };
    }
  }
  return st;
}

function leeresSchiff(id: number, name: string, zustand: Schiff['zustand']): Schiff {
  return { id, name, zustand, mannschaft: 0, auftrag: null, heimkehr: 0, ladung: { silber: 0, nahrung: 0, eisen: 0 }, waren: {}, bauFertig: 0 };
}

// ---------- Hilfswerte ----------

export function fahrtDauer(d: Daten, st: Spielstand, zielId: string, /** Anführer an Bord */ anfuehrerId?: number): number {
  const stunden = weglaengeKm(weg(d, zielId)) / d.regeln.zeit.kmProStunde;
  let ms = Math.round(stunden * STUNDE * (an('winterlager') ? fahrtFaktor(d, st, zielId) : 1) * wirkung(anfuehrerNach(st, anfuehrerId), 'fahrt'));
  if (st.fahrten === 0 && zielId === d.volk.ersteFahrt) ms = Math.min(ms, d.regeln.zeit.ersteFahrtHoechstensMinuten * 60_000);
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

/** Was der Spieler über die Verteidigung weiß (kann veraltet sein). */
export function schaetzung(st: Spielstand, zielId: string): { schaetzung: Schaetzung; alterMs: number } {
  const w = st.ziele[zielId].wissen;
  return w ? { schaetzung: w.schaetzung, alterMs: st.jetzt - w.zeit } : { schaetzung: 'unbekannt', alterMs: 0 };
}

export function erkunden(d: Daten, st: Spielstand, zielId: string, zeit: number): Exclude<Schaetzung, 'unbekannt'> {
  const v = verteidigung(d, st, zielId, zeit);
  const g = d.regeln.kundschaft.schaetzungGrenzen;
  const s = v < g.schwach ? 'schwach' : v < g.mittel ? 'mittel' : 'stark';
  st.ziele[zielId].wissen = { schaetzung: s, zeit };
  return s;
}

export function kannHandeln(d: Daten, st: Spielstand, zielId: string): string | null {
  if (!istMarkt(ort(d, zielId))) return 'fehler.keinMarkt';
  if (st.ziele[zielId].handelsSperreBis > st.jetzt) return 'fehler.handelGesperrt';
  return null;
}

function mannschaftUnterwegs(st: Spielstand): number {
  return st.schiffe.reduce((a, s) => {
    if (s.zustand !== 'hinfahrt' && s.zustand !== 'heimfahrt' && s.zustand !== 'wartet') return a;
    const siedler = s.zustand === 'hinfahrt' && s.auftrag?.art === 'siedeln' ? s.auftrag.siedler : 0;
    return a + s.mannschaft + siedler;
  }, 0);
}
function garnisonen(st: Spielstand): number {
  return Object.values(st.besitz ?? {}).reduce((a, b) => a + b.garnison, 0);
}
/** Wie viele Leute höchstens (daheim, auf Fahrt, in Garnisonen). Wächst mit Titeln und eigenen Orten. */
export function hoechstensLeute(d: Daten, st: Spielstand): number {
  const grund = d.regeln.wirtschaft.hoechstensLeute;
  if (!an('wachsendeHalle')) return grund;
  const h = d.regeln.halle;
  const titel = an('titel') ? st.titel ?? 0 : 0;
  const orte = Object.keys(st.besitz ?? {}).length + Object.keys(st.siedlungen ?? {}).length;
  return grund + titel * h.proTitel + orte * h.proOrt;
}

export function bevoelkerung(st: Spielstand): number {
  return st.leute + st.krieger + mannschaftUnterwegs(st) + garnisonen(st);
}

// ---------- Zufall (immer gleich bei gleichem Spielstand) ----------

export function wuerfeln(st: Spielstand): number {
  let t = (st.seed + st.wuerfe++ * 0x6d2b79f5) >>> 0;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// ---------- Vorspulen ----------

function naechstesEreignis(d: Daten, st: Spielstand): number {
  let t = Infinity;
  for (const s of st.schiffe) {
    if (s.zustand === 'hinfahrt' && s.auftrag) t = Math.min(t, s.auftrag.ankunft);
    if (s.zustand === 'heimfahrt') t = Math.min(t, s.heimkehr);
    if (s.zustand === 'imBau') t = Math.min(t, s.bauFertig);
  }
  for (const b of Object.values(st.besitz ?? {})) t = Math.min(t, b.naechsterAngriff, b.gewarnt ? Infinity : warnZeit(d, b));
  for (const rv of Object.values(st.rivalen ?? {})) t = Math.min(t, rv.naechste);
  t = Math.min(t, ereignisZeit(st));
  t = Math.min(t, naechstesTributEnde(st));
  return t;
}

function wirtschaften(d: Daten, st: Spielstand, ms: number): void {
  const w = d.regeln.wirtschaft;
  const h = ms / STUNDE;
  const alle = bevoelkerung(st);
  const grenze = hoechstensLeute(d, st);
  // Leute wachsen gleichmäßig. Für die Nahrung zählt der Mittelwert, so ist das Ergebnis
  // gleich, egal ob in einem großen oder vielen kleinen Schritten gerechnet wird.
  let plus = 0;
  if (st.nahrung > 0 && alle < grenze) {
    plus = Math.min(((w.grundwachstumLeuteProStunde * d.volk.bevoelkerungswachstum) / 100) * h, grenze - alle);
  }
  // Ruhm verblasst langsam. Solange er da ist, schließen sich freie Krieger mit eigenen Waffen an.
  const ru = d.regeln.ruhm;
  const k = ru.abbauProTag / 24;
  const ruhmSumme = k > 0 ? (st.ruhm * (1 - Math.exp(-k * h))) / k : st.ruhm * h;
  st.ruhm *= Math.exp(-k * h);
  let zulaufRoh = (ruhmSumme * ru.kriegerProRuhmProTag) / 24;
  if (an('ruhmGrenze')) {
    // Höchstens so viele am Tag, und nur, solange es zu essen gibt.
    // Genau gerechnet: bis der Ruhm unter die Grenze fällt, kommt die Höchstzahl, danach weniger.
    const grenze = ru.zulaufHoechstensProTag / ru.kriegerProRuhmProTag; // Ruhm, ab dem die Höchstzahl erreicht ist
    const r0 = st.ruhm / Math.exp(-k * h); // Ruhm am Anfang des Schritts
    const t1 = r0 <= grenze ? 0 : k > 0 ? Math.min(h, Math.log(r0 / grenze) / k) : h;
    const rest = k > 0 ? (r0 * (Math.exp(-k * t1) - Math.exp(-k * h))) / k : r0 * (h - t1);
    zulaufRoh = st.nahrung > 0 ? (ru.zulaufHoechstensProTag * t1 + rest * ru.kriegerProRuhmProTag) / 24 : 0;
  }
  const zulauf = Math.min(zulaufRoh, Math.max(0, grenze - alle - plus));
  const mittel = alle + plus / 2 + zulauf / 2;
  const bauern = st.leute + plus / 2;
  st.nahrung += (bauern * w.nahrungProBauerProStunde - mittel * w.nahrungVerbrauchProKopfProStunde) * h;
  st.nahrung = Math.max(0, Math.min(w.nahrungLager, st.nahrung));
  st.leute += plus;
  st.krieger += zulauf;
  // Steuern: jeder Einwohner zahlt etwas Silber, auch wer gerade auf Fahrt ist.
  st.silber += mittel * w.steuerSilberProKopfProStunde * h;
  st.eisen += ((w.grundEisenProStunde * d.volk.eigenesEisen) / 100) * h;
  // Tribut von Orten, die Schutzgeld gezahlt haben
  st.silber += tributImZeitraum(st, st.jetzt, st.jetzt + ms);

  // Siedlungen wachsen bis zu ihrem Platz und liefern Nahrung, Silber und etwas Eisen nach Hause.
  const sr = d.regeln.siedeln;
  for (const [id, sd] of Object.entries(st.siedlungen)) {
    const platz = ort(d, id).platz ?? 0;
    const mehr = Math.max(0, Math.min(((sr.wachstumProStunde * d.volk.bevoelkerungswachstum) / 100) * h, platz - sd.leute));
    const mittel = sd.leute + mehr / 2;
    st.nahrung = Math.min(w.nahrungLager, st.nahrung + mittel * sr.nahrungProKopfProStunde * h);
    st.silber += mittel * w.steuerSilberProKopfProStunde * h;
    st.eisen += mittel * (ort(d, id).eisenProKopf ?? 0) * h;
    sd.leute += mehr;
  }

  // Eingenommene Orte liefern je nach Schwerpunkt und zahlen Steuern
  const sw = d.regeln.staedte;
  const bonus = new Set((an('laender') ? beherrschteLaender(st) : []).flatMap((l) => l.orte));
  for (const [id, b] of Object.entries(st.besitz)) {
    const stark = (ort(d, id).staerke ?? 1) * (bonus.has(id) ? 1 + laenderDaten.ertragBonus : 1);
    const e = sw.ertragProStaerkeProStunde[b.schwerpunkt] as { nahrung?: number; eisen?: number; silber?: number };
    st.nahrung = Math.min(w.nahrungLager, st.nahrung + (e.nahrung ?? 0) * stark * h);
    st.eisen += (e.eisen ?? 0) * stark * h;
    st.silber += ((e.silber ?? 0) + sw.steuerSilberProStaerkeProStunde) * stark * h;
  }
}

/** Rechnet den Spielstand bis zum Zeitpunkt "bis" weiter. Gibt die neuen Meldungen zurück. */
export function vorspulen(d: Daten, st: Spielstand, bis: number): Meldung[] {
  const neu: Meldung[] = [];
  while (st.jetzt < bis) {
    const ziel = Math.min(bis, naechstesEreignis(d, st), st.jetzt + SCHRITT);
    wirtschaften(d, st, ziel - st.jetzt);
    st.jetzt = ziel;
    ereignisseAbarbeiten(d, st, neu);
    titelPruefen(st, neu);
  }
  ereignisseAbarbeiten(d, st, neu);
  titelPruefen(st, neu);
  anfuehrerWeiter(st);
  melden(d, st, neu);
  return neu;
}

/** Neue Meldungen ablegen, für die Saga mitzählen und deren Lohn auszahlen. */
function melden(d: Daten, st: Spielstand, neu: Meldung[]): void {
  st.saga ??= leereSaga();
  for (const m of neu) sagaZaehlen(d, st.saga, m);
  if (an('saga')) neu.push(...sagaPruefen(st, st.jetzt));
  st.meldungen.push(...neu);
  if (st.meldungen.length > 200) st.meldungen.splice(0, st.meldungen.length - 200);
}

/** Ein anderes Volk plündert ein Ziel: dort ist dann weniger zu holen, und man ist wachsamer. */
function rivaleFaehrt(d: Daten, st: Spielstand, volkId: string, neu: Meldung[]): void {
  const rv = st.rivalen![volkId];
  const rr = d.regeln.rivalen;
  const zeit = rv.naechste;
  const heim = VOELKER.find((v) => v.id === volkId)!.heimat;
  const reich = Math.min(rr.reichweiteKmHoechstens, rr.reichweiteKmStart + rv.fahrten * rr.reichweiteKmProFahrt);
  const moeglich = d.orte
    .filter((o) => o.art === 'ort' && !st.besitz[o.id] && d.wege[`${heim}>${o.id}`])
    .map((o) => ({ id: o.id, km: weglaengeKm(d.wege[`${heim}>${o.id}`]) }))
    .filter((x) => x.km <= reich);
  if (moeglich.length) {
    const summe = moeglich.reduce((n, x) => n + 1 / x.km, 0);
    let w = wuerfeln(st) * summe;
    const ziel = moeglich.find((x) => (w -= 1 / x.km) <= 0) ?? moeglich[moeglich.length - 1];
    const z = st.ziele[ziel.id];
    z.anteil = Math.max(0, aktuelleBeute(d, st, ziel.id, zeit) - rr.beuteNehmen);
    z.wachsamkeit = aktuelleWachsamkeit(d, st, ziel.id, zeit) + d.regeln.pluendern.wachsamkeitProUeberfall * rr.wachsamkeit;
    z.seit = zeit;
    neu.push({ zeit, art: 'rivale', volk: volkId, ziel: ziel.id });
  }
  rv.fahrten++;
  rv.naechste = zeit + (rr.abstandTageMin + (rr.abstandTageMax - rr.abstandTageMin) * wuerfeln(st)) * TAG;
}

function warnZeit(d: Daten, b: Besitz): number {
  return b.naechsterAngriff - d.regeln.staedte.warnungStunden * 3_600_000;
}

function ereignisseAbarbeiten(d: Daten, st: Spielstand, neu: Meldung[]): void {
  for (const [id, b] of Object.entries(st.besitz).sort((a, c) => (a[0] < c[0] ? -1 : 1))) {
    if (an('warnung') && !b.gewarnt && warnZeit(d, b) <= st.jetzt && b.naechsterAngriff > st.jetzt) {
      b.gewarnt = true;
      neu.push({ zeit: warnZeit(d, b), art: 'warnung', ziel: id, stunden: d.regeln.staedte.warnungStunden });
    }
  }
  tributeBeenden(st, neu);
  for (;;) {
    const rivale = Object.entries(st.rivalen ?? {}).filter(([, rv]) => rv.naechste <= st.jetzt).sort((a, b) => a[1].naechste - b[1].naechste || (a[0] < b[0] ? -1 : 1))[0];
    if (!rivale) break;
    rivaleFaehrt(d, st, rivale[0], neu);
  }
  for (;;) {
    const faellig = Object.entries(st.besitz).filter(([, b]) => b.naechsterAngriff <= st.jetzt).sort((a, b) => a[1].naechsterAngriff - b[1].naechsterAngriff || (a[0] < b[0] ? -1 : 1))[0];
    if (!faellig) break;
    gegenangriff(d, st, faellig[0], neu);
  }
  for (;;) {
    const s = st.schiffe
      .filter((x) =>
        (x.zustand === 'hinfahrt' && x.auftrag!.ankunft <= st.jetzt) ||
        (x.zustand === 'heimfahrt' && x.heimkehr <= st.jetzt) ||
        (x.zustand === 'imBau' && x.bauFertig <= st.jetzt))
      .sort((a, b) => zeitpunkt(a) - zeitpunkt(b) || a.id - b.id)[0];
    if (!s) break;
    if (s.zustand === 'imBau') {
      s.zustand = 'daheim';
      st.krieger += artWerte(d, s.art).kosten.leute; // die Leute werden die Mannschaft des neuen Schiffs
      neu.push({ zeit: s.bauFertig, art: 'schiffFertig', schiff: s.name });
    } else if (s.zustand === 'heimfahrt') {
      heimkehren(st, s, neu);
    } else if (s.auftrag!.art === 'ueberfall' && s.auftrag!.selbst) {
      s.zustand = 'wartet';
      if (erkundetBeiAnkunft(st, s)) erkunden(d, st, s.auftrag!.ziel, s.auftrag!.ankunft); // listiger Anführer späht vorher
      neu.push({ zeit: s.auftrag!.ankunft, art: 'bereit', schiff: s.name, ziel: s.auftrag!.ziel });
    } else if (s.auftrag!.art === 'ueberfall') {
      ueberfallen(d, st, s, neu);
    } else if (s.auftrag!.art === 'verstaerken') {
      verstaerken(d, st, s, neu);
    } else if (s.auftrag!.art === 'siedeln') {
      siedeln(d, st, s, neu);
    } else if (s.auftrag!.art === 'schutzgeld') {
      schutzgeldFordern(d, st, s, neu, wuerfeln(st));
    } else if (s.auftrag!.art === 'kundschaft') {
      const a = s.auftrag!;
      neu.push({ zeit: a.ankunft, art: 'kundschaft', schiff: s.name, ziel: a.ziel, schaetzung: erkunden(d, st, a.ziel, a.ankunft) });
      zurueckSchicken(s);
    } else {
      handeln(d, st, s, neu);
    }
  }
  ereignissePruefen(d, st, neu); // Ereignisse mit Entscheidungen (src/core/ereignisse.ts)
}

function zeitpunkt(s: Schiff): number {
  return s.zustand === 'hinfahrt' ? s.auftrag!.ankunft : s.zustand === 'heimfahrt' ? s.heimkehr : s.bauFertig;
}

function heimkehren(st: Spielstand, s: Schiff, neu: Meldung[]): void {
  st.krieger += s.mannschaft;
  st.silber += s.ladung.silber;
  st.nahrung += s.ladung.nahrung;
  st.eisen += s.ladung.eisen;
  // Waren ins Lager. Was keinen Platz findet, wird gleich in Lejre verkauft.
  let verkauftDaheim = 0;
  for (const [ware, menge] of Object.entries(s.waren)) {
    const passt = Math.max(0, Math.min(menge, LAGERPLATZ - lagerBelegt(st.lager)));
    if (passt > 0) st.lager[ware] = (st.lager[ware] ?? 0) + passt;
    const rest = menge - passt;
    if (rest > 0) { const erloes = Math.floor(rest * lejrePreis(ware)); st.silber += erloes; verkauftDaheim += erloes; }
  }
  neu.push({ zeit: s.heimkehr, art: 'heimkehr', schiff: s.name, mannschaft: s.mannschaft, ladung: { ...s.ladung }, waren: { ...s.waren }, verkauftDaheim });
  anfuehrerHeim(st, s, s.auftrag?.art === 'ueberfall' && (s.ladung.silber + s.ladung.eisen + s.ladung.nahrung > 0 || Object.keys(s.waren).length > 0), s.heimkehr, neu);
  s.waren = {};
  s.zustand = 'daheim';
  for (const id of s.verband ?? []) { const b = st.schiffe.find((x) => x.id === id); if (b) b.zustand = 'daheim'; }
  delete s.verband;
  s.mannschaft = 0;
  s.auftrag = null;
  s.ladung = { silber: 0, nahrung: 0, eisen: 0 };
}

function zurueckSchicken(s: Schiff): void {
  const a = s.auftrag!;
  s.zustand = 'heimfahrt';
  s.heimkehr = a.ankunft + a.dauer;
}

type Ausgang = { art: 'sieg' | 'knapp'; verluste: number } | { art: 'total' };

function ueberfallen(d: Daten, st: Spielstand, s: Schiff, neu: Meldung[]): void {
  const a = s.auftrag!;
  const p = d.regeln.pluendern;
  const zeit = a.ankunft;
  const abwehr = verteidigung(d, st, a.ziel, zeit);
  const kraft = s.mannschaft * d.volk.kampfStaerke * schiffFaktor(st, s, 'kraft') * (1 - p.zufallSpanne + 2 * p.zufallSpanne * wuerfeln(st));
  const verhaeltnis = abwehr > 0 ? kraft / abwehr : 99;
  const vf = schiffFaktor(st, s, 'verluste'); // Anführer: Berserker mehr, Vorsichtige weniger Verluste
  let ausgang: Ausgang;
  if (verhaeltnis >= 1) ausgang = { art: 'sieg', verluste: Math.min(s.mannschaft, Math.round((s.mannschaft * 0.2 * vf) / verhaeltnis ** 1.5)) };
  else if (verhaeltnis >= p.knappVerlorenAb) ausgang = { art: 'knapp', verluste: Math.min(s.mannschaft, Math.round(s.mannschaft * (0.35 + (1 - verhaeltnis) * 1.2) * vf)) };
  else ausgang = { art: 'total' };
  ueberfallAuswerten(d, st, s, neu, zeit, ausgang);
}

/** Ein Schiff, das am Ziel wartet: die Schlacht ist geschlagen (selbst geführt oder ausgerechnet). */
export function schlachtBeenden(d: Daten, st: Spielstand, schiffId: number, sieg: boolean, ueberlebende: number): Meldung[] {
  const s = st.schiffe.find((x) => x.id === schiffId);
  if (!s || s.zustand !== 'wartet' || !s.auftrag) return [];
  const neu: Meldung[] = [];
  const verluste = Math.max(0, s.mannschaft - Math.max(0, Math.round(ueberlebende)));
  const ausgang: Ausgang = ueberlebende < 1 ? { art: 'total' } : { art: sieg ? 'sieg' : 'knapp', verluste };
  // Ab jetzt läuft die Heimfahrt
  s.auftrag.ankunft = st.jetzt;
  ueberfallAuswerten(d, st, s, neu, st.jetzt, ausgang);
  melden(d, st, neu);
  return neu;
}

/** Ein wartendes Schiff fährt ohne Kampf heim. */
export function ohneKampfHeim(st: Spielstand, schiffId: number): void {
  const s = st.schiffe.find((x) => x.id === schiffId);
  if (!s || s.zustand !== 'wartet' || !s.auftrag) return;
  s.auftrag.ankunft = st.jetzt;
  st.meldungen.push({ zeit: st.jetzt, art: 'abgebrochen', schiff: s.name, ziel: s.auftrag.ziel });
  zurueckSchicken(s);
}

function ueberfallAuswerten(d: Daten, st: Spielstand, s: Schiff, neu: Meldung[], zeit: number, ausgang: Ausgang): void {
  const a = s.auftrag!;
  const p = d.regeln.pluendern;
  const beuteAnteil = aktuelleBeute(d, st, a.ziel, zeit);
  const wache = aktuelleWachsamkeit(d, st, a.ziel, zeit);
  let genommen = 0;
  if (ausgang.art === 'sieg') {
    const verluste = ausgang.verluste;
    s.mannschaft -= verluste;
    const voll = ort(d, a.ziel).beute!;
    // Das Schiff fasst eine feste Menge. Zuerst Silber, dann Eisen, dann Nahrung.
    let platz = ladungVon(d, s, st);
    const nimm = (menge: number) => { const n = Math.min(platz, Math.floor(menge * beuteAnteil)); platz -= n; return n; };
    let silber = nimm(voll.silber);
    const eisen = nimm(voll.eisen);
    const waren: Record<string, number> = {};
    let warenVoll = 0, warenGenommen = 0;
    for (const [ware, menge] of Object.entries(ort(d, a.ziel).beuteWaren ?? {})) {
      const n = nimm(menge);
      warenVoll += menge; warenGenommen += n;
      if (n > 0) waren[ware] = n;
    }
    const nahrung = nimm(voll.nahrung);
    // Der allererste Sieg: ein versteckter Schatz füllt das Silber auf (zählt nicht als Beute des Ortes)
    let schatz = 0;
    if (an('ersteBeute') && !st.ersteBeute) {
      st.ersteBeute = true;
      schatz = Math.max(0, d.regeln.ersteBeute.silberMindestens - silber);
    }
    const ortSilber = silber;
    silber += schatz;
    s.ladung = { silber, nahrung, eisen };
    s.waren = waren;
    const gesamt = voll.silber + voll.eisen + voll.nahrung + warenVoll;
    genommen = gesamt > 0 ? (ortSilber + eisen + nahrung + warenGenommen) / gesamt : beuteAnteil;
    neu.push({ zeit, art: 'sieg', schiff: s.name, ziel: a.ziel, verluste, beute: { ...s.ladung }, waren: { ...waren }, ...(schatz ? { schatz } : {}) });
    st.ruhm += (ort(d, a.ziel).staerke ?? 1) * d.regeln.ruhm.proStaerkeBeiSieg + silber * d.regeln.ruhm.proSilberBeute;
    if (a.art === 'ueberfall' && a.garnison) einnehmen(d, st, s, a.ziel, a.garnison, zeit, neu);
    zurueckSchicken(s);
  } else if (ausgang.art === 'knapp') {
    const verluste = Math.min(s.mannschaft, ausgang.verluste);
    s.mannschaft -= verluste;
    st.ruhm = Math.max(0, st.ruhm + d.regeln.ruhm.knappVerloren);
    neu.push({ zeit, art: 'knapp', schiff: s.name, ziel: a.ziel, verluste, ueberlebende: s.mannschaft });
    if (s.mannschaft > 0) zurueckSchicken(s);
    else schiffVerlieren(st, s, neu, zeit);
  } else {
    st.ruhm = Math.max(0, st.ruhm + d.regeln.ruhm.totalverlust);
    neu.push({ zeit, art: 'totalverlust', schiff: s.name, ziel: a.ziel, mannschaft: s.mannschaft });
    schiffVerlieren(st, s, neu, zeit);
  }
  tributBrechen(st, a.ziel, zeit, neu);
  const z = st.ziele[a.ziel];
  z.anteil = Math.max(0, beuteAnteil - genommen);
  z.wachsamkeit = wache + p.wachsamkeitProUeberfall;
  z.seit = zeit;
  z.handelsSperreBis = zeit + p.handelsSperreTage * TAG;
  if (s.mannschaft > 0 && st.schiffe.includes(s)) erkunden(d, st, a.ziel, zeit);
}

function schiffVerlieren(st: Spielstand, s: Schiff, neu: Meldung[] = [], zeit = st.jetzt): void {
  const weg = new Set([s.id, ...(s.verband ?? [])]);
  anfuehrerVerloren(st, [...weg], zeit, neu);
  st.schiffe = st.schiffe.filter((x) => !weg.has(x.id));
}

/** Wie viele Schiffe fahren zusammen (das führende mitgezählt)? */
export function flottenGroesse(s: Schiff): number {
  return 1 + (s.verband?.length ?? 0);
}

export function ladungVon(d: Daten, s: Schiff, st?: Spielstand): number {
  return st && an('schiffsarten') ? platzFuerLadung(d, st, s) : d.regeln.schiff.ladung * flottenGroesse(s);
}

function handeln(d: Daten, st: Spielstand, s: Schiff, neu: Meldung[]): void {
  const a = s.auftrag as Extract<Auftrag, { art: 'handel' }>;
  if (st.ziele[a.ziel].handelsSperreBis > a.ankunft) {
    s.ladung = { silber: a.silber, nahrung: 0, eisen: 0 };
    s.waren = { ...a.verkaufen };
    neu.push({ zeit: a.ankunft, art: 'handelAbgelehnt', schiff: s.name, ziel: a.ziel, silber: a.silber });
    zurueckSchicken(s);
    return;
  }
  if (ort(d, a.ziel).art === 'ort') erkunden(d, st, a.ziel, a.ankunft);
  // Erst verkaufen, dann mit allem Silber einkaufen.
  let silber = a.silber, erloes = 0;
  const verkauft: Record<string, number> = {};
  for (const [ware, menge] of Object.entries(a.verkaufen)) {
    if (menge <= 0) continue;
    const e = Math.floor(verkaufen(d, st.markt, a.ziel, ware, menge, a.ankunft) * schiffFaktor(st, s, 'preis'));
    erloes += e; silber += e; verkauft[ware] = menge;
  }
  let gekauft: { ware: string; menge: number; kosten: number } | null = null;
  s.waren = {};
  let eisen = 0;
  if (a.kaufen) {
    // Händler-Anführer: billiger einkaufen (mehr Ware fürs gleiche Silber)
    const pf = schiffFaktor(st, s, 'preis');
    const k = kaufen(d, st.markt, a.ziel, a.kaufen, silber * pf, ladungVon(d, s, st), a.ankunft);
    k.kosten = Math.min(silber, Math.ceil(k.kosten / pf));
    silber -= k.kosten;
    gekauft = { ware: a.kaufen, ...k };
    if (a.kaufen === 'eisen') eisen = k.menge; else if (k.menge > 0) s.waren[a.kaufen] = k.menge;
  }
  s.ladung = { silber, nahrung: 0, eisen };
  neu.push({ zeit: a.ankunft, art: 'handel', schiff: s.name, ziel: a.ziel, verkauft, erloes, gekauft });
  zurueckSchicken(s);
}

function siedeln(d: Daten, st: Spielstand, s: Schiff, neu: Meldung[]): void {
  const a = s.auftrag as Extract<Auftrag, { art: 'siedeln' }>;
  const da = st.siedlungen[a.ziel];
  const platz = ort(d, a.ziel).platz ?? 0;
  const bleiben = Math.min(a.siedler, Math.max(0, Math.floor(platz - (da?.leute ?? 0))));
  if (da) da.leute += bleiben;
  else { st.siedlungen[a.ziel] = { leute: bleiben }; st.ruhm += d.regeln.ruhm.siedlungGegruendet; }
  // Wer keinen Platz mehr findet, fährt wieder mit heim.
  st.leute += a.siedler - bleiben;
  neu.push({ zeit: a.ankunft, art: 'siedlung', schiff: s.name, ziel: a.ziel, siedler: bleiben, neu: !da });
  zurueckSchicken(s);
}

// ---------- Eingenommene Orte ----------

export function mindestGarnison(d: Daten, zielId: string): number {
  const o = ort(d, zielId), sw = d.regeln.staedte;
  const grund = sw.garnisonProStaerke * (o.staerke ?? 1);
  return an('garnisonSicher') ? Math.max(grund, Math.ceil((o.verteidigung ?? 0) * sw.mindestGarnisonAnteil)) : grund;
}

/** Wie viele Angreifer höchstens und mindestens kommen (bei so vielen eigenen Orten) */
function angreiferSpanne(d: Daten, zielId: string, besitzZahl: number): [number, number] {
  const sw = d.regeln.staedte;
  const v = (ort(d, zielId).verteidigung ?? 20) * (1 + sw.angreiferProBesitz * (Math.max(1, besitzZahl) - 1));
  return [v * sw.angreiferMin, v * sw.angreiferMax];
}

/**
 * Chance, dass die Garnison den nächsten Gegenangriff übersteht (0..1), genau nach den Regeln in gegenangriff().
 * besitzZahl: eigene Orte zusammen (mit diesem). Ohne Angabe: wie jetzt, bei einem neuen Ort einer mehr.
 */
export function haltChance(d: Daten, st: Spielstand, zielId: string, garnison: number, w: { plan?: Plan; wall?: boolean; besitzZahl?: number } = {}): number {
  const sw = d.regeln.staedte;
  const b = st.besitz[zielId];
  const zahl = w.besitzZahl ?? Object.keys(st.besitz).length + (b ? 0 : 1);
  const plan = w.plan ?? b?.plan ?? 'halten';
  const mauer = w.wall ? d.regeln.befestigung.mauerFaktor : b ? mauerFaktor(d, b, b.naechsterAngriff) : sw.mauerFaktor;
  const f = plan === 'ausfallen' ? sw.ausfallFaktor : mauer;
  const [amin, amax] = angreiferSpanne(d, zielId, zahl);
  if (garnison <= 0) return 0;
  // Beide Würfel gleich verteilt: Angreiferzahl und Glück. Durchzählen auf einem feinen Raster.
  const N = 60;
  let gut = 0;
  for (let i = 0; i < N; i++) {
    const a = Math.max(1, Math.round(amin + ((amax - amin) * (i + 0.5)) / N));
    if (plan === 'aufgeben' && a > garnison * mauer) continue;
    for (let j = 0; j < N; j++) {
      const glueck = 1 - sw.zufallSpanne + (2 * sw.zufallSpanne * (j + 0.5)) / N;
      if (garnison * f * glueck >= a) gut++;
    }
  }
  return gut / (N * N);
}

/** Ab so vielen Mann hält der Ort den nächsten Angriff mit guter Chance (sicherChance in regeln.json). */
export function sichereGarnison(d: Daten, st: Spielstand, zielId: string, w: { plan?: Plan; wall?: boolean; besitzZahl?: number } = {}): number {
  const ziel = d.regeln.staedte.sicherChance;
  const [, amax] = angreiferSpanne(d, zielId, w.besitzZahl ?? Object.keys(st.besitz).length + (st.besitz[zielId] ? 0 : 1));
  let unten = mindestGarnison(d, zielId), oben = Math.ceil(amax) + 1;
  if (haltChance(d, st, zielId, unten, w) >= ziel) return unten;
  while (oben - unten > 1) {
    const m = Math.floor((unten + oben) / 2);
    if (haltChance(d, st, zielId, m, w) >= ziel) oben = m; else unten = m;
  }
  return oben;
}

export function kannEinnehmen(d: Daten, zielId: string): boolean {
  const o = ort(d, zielId);
  return o.art === 'ort' && o.kampf !== 'kloster';
}

function angriffAbstand(d: Daten, st: Spielstand): number {
  const sw = d.regeln.staedte;
  return (sw.angriffAbstandTageMin + (sw.angriffAbstandTageMax - sw.angriffAbstandTageMin) * wuerfeln(st)) * TAG;
}

function einnehmen(d: Daten, st: Spielstand, s: Schiff, zielId: string, wunsch: number, zeit: number, neu: Meldung[]): void {
  const min = mindestGarnison(d, zielId);
  const garnison = Math.min(wunsch, s.mannschaft - d.regeln.schiff.mannschaftMindestens);
  if (garnison < min) { neu.push({ zeit, art: 'zuWenigFuerGarnison', ziel: zielId }); return; }
  s.mannschaft -= garnison;
  st.besitz[zielId] = { garnison, schwerpunkt: 'landwirtschaft', plan: 'halten', verlustgrenze: 0.5, naechsterAngriff: zeit + angriffAbstand(d, st) };
  st.ruhm += (ort(d, zielId).staerke ?? 1) * d.regeln.ruhm.proStaerkeBeiSieg;
  neu.push({ zeit, art: 'eingenommen', ziel: zielId, garnison });
  const land = LAENDER.find((l) => l.orte.includes(zielId));
  if (land && land.orte.every((id) => st.besitz[id])) {
    st.ruhm += laenderDaten.ruhm;
    neu.push({ zeit, art: 'land', land: land.id });
  }
}

function verstaerken(d: Daten, st: Spielstand, s: Schiff, neu: Meldung[]): void {
  const a = s.auftrag!;
  const b = st.besitz[a.ziel];
  const bleiben = b ? Math.max(0, s.mannschaft - d.regeln.schiff.mannschaftMindestens) : 0;
  if (b) b.garnison += bleiben;
  s.mannschaft -= bleiben;
  neu.push({ zeit: a.ankunft, art: 'verstaerkt', schiff: s.name, ziel: a.ziel, mann: bleiben });
  zurueckSchicken(s);
}

/** Der Feind will einen eingenommenen Ort zurück. Die Garnison kämpft nach ihrem Plan. */
function gegenangriff(d: Daten, st: Spielstand, zielId: string, neu: Meldung[]): void {
  const b = st.besitz[zielId];
  const sw = d.regeln.staedte;
  const zeit = b.naechsterAngriff;
  const o = ort(d, zielId);
  const angreifer = Math.round((o.verteidigung ?? 20) * (sw.angreiferMin + (sw.angreiferMax - sw.angreiferMin) * wuerfeln(st))
    * (1 + sw.angreiferProBesitz * (Object.keys(st.besitz).length - 1)));
  const glueck = 1 - sw.zufallSpanne + 2 * sw.zufallSpanne * wuerfeln(st);
  const verlieren = (verluste: number, ausgang: 'verloren' | 'aufgegeben') => {
    const heim = Math.max(0, b.garnison - verluste);
    st.krieger += heim; // die Überlebenden schlagen sich nach Hause durch
    delete st.besitz[zielId];
    const z = st.ziele[zielId];
    z.anteil = 0.3; z.seit = zeit; z.wachsamkeit = aktuelleWachsamkeit(d, st, zielId, zeit) + 1;
    st.ruhm = Math.max(0, st.ruhm + d.regeln.ruhm.knappVerloren * 2);
    neu.push({ zeit, art: 'angriff', ziel: zielId, angreifer, ausgang, verluste, heim, beute: 0 });
  };
  const mauer = mauerFaktor(d, b, zeit); // mit Wall stärker
  if (b.plan === 'aufgeben' && angreifer > b.garnison * mauer) { verlieren(0, 'aufgegeben'); return; }
  const ausfall = b.plan === 'ausfallen';
  const kraft = b.garnison * (ausfall ? sw.ausfallFaktor : mauer) * glueck;
  const verhaeltnis = kraft / Math.max(1, angreifer);
  if (verhaeltnis >= 1) {
    const verluste = Math.min(b.garnison, Math.round((b.garnison * 0.25) / verhaeltnis ** 1.5));
    b.garnison -= verluste;
    const beute = ausfall ? angreifer * sw.ausfallBeuteProAngreifer : 0;
    st.silber += beute;
    b.naechsterAngriff = zeit + angriffAbstand(d, st) * (ausfall ? sw.ausfallPauseFaktor : 1);
    b.gewarnt = false;
    neu.push({ zeit, art: 'angriff', ziel: zielId, angreifer, ausgang: ausfall ? 'zurueckgeschlagen' : 'gehalten', verluste, heim: 0, beute });
    if (b.garnison < 1) verlieren(0, 'verloren');
    return;
  }
  const anteil = Math.min(1, 0.35 + (1 - verhaeltnis) * 1.2);
  verlieren(Math.round(b.garnison * Math.min(anteil, b.verlustgrenze)), 'verloren');
}

export function besitzEinstellen(st: Spielstand, zielId: string, w: { schwerpunkt?: Schwerpunkt; plan?: Plan; verlustgrenze?: number }): void {
  const b = st.besitz[zielId];
  if (!b) return;
  if (w.schwerpunkt) b.schwerpunkt = w.schwerpunkt;
  if (w.plan) b.plan = w.plan;
  if (w.verlustgrenze !== undefined) b.verlustgrenze = Math.max(0.1, Math.min(1, w.verlustgrenze));
}

/** Höchstzahl der Schiffe: Grundwert plus eine je Ort mit Werft. */
export function hoechstensSchiffe(d: Daten, st: Spielstand): number {
  return d.regeln.schiff.hoechstensSchiffe + Object.values(st.besitz).filter((b) => b.schwerpunkt === 'werft').length * d.regeln.staedte.schiffeProWerft
    + titelVorteil(st).schiffe;
}

// ---------- Befehle des Spielers ----------
// Jeder Befehl gibt null zurück, wenn er geklappt hat, sonst einen Grund (Textschlüssel).

export type Absicht = 'ueberfall' | 'erobern' | 'handel' | 'kundschaft' | 'siedeln' | 'verstaerken' | 'schutzgeld';

/** Was man an einem Ort tun kann. */
export function absichtenFuer(d: Daten, zielId: string, st?: Spielstand): Absicht[] {
  const o = ort(d, zielId);
  if (o.art === 'siedlung') return ['siedeln'];
  if (o.art === 'nachbar') return ['handel'];
  if (o.art !== 'ort') return [];
  if (st?.besitz?.[zielId]) return ['verstaerken'];
  const liste: Absicht[] = ['ueberfall'];
  if (kannEinnehmen(d, zielId)) liste.push('erobern');
  if (istMarkt(o)) liste.push('handel');
  if (st && schutzgeldMoeglich(d, st, zielId)) liste.push('schutzgeld');
  liste.push('kundschaft');
  return liste;
}

/** Nahrung, die Siedler für den Anfang mitnehmen müssen. */
export function siedlerNahrung(d: Daten, siedler: number): number {
  return Math.ceil(siedler * d.regeln.siedeln.nahrungProSiedler);
}

export function losfahren(
  d: Daten, st: Spielstand, schiffId: number, zielId: string, absicht: Absicht, mannschaft: number, silber = 0, siedler = 0,
  ware: { verkaufen?: Record<string, number>; kaufen?: string | null; /** Schlacht selbst führen */ selbst?: boolean; /** Garnison beim Erobern */ garnison?: number;
    /** Weitere Schiffe im Hafen, die als Flotte mitfahren */ begleiter?: number[];
    /** Anführer an Bord des (führenden) Schiffs */ anfuehrer?: number } = {},
): string | null {
  const s = st.schiffe.find((x) => x.id === schiffId);
  if (!s || s.zustand !== 'daheim') return 'fehler.schiffNichtDa';
  const o = ort(d, zielId);
  const r = d.regeln.schiff;
  mannschaft = Math.floor(mannschaft);
  const mindestens = absicht === 'kundschaft' ? d.regeln.kundschaft.mannschaftMindestens : r.mannschaftMindestens;
  if (!absichtenFuer(d, zielId, st).includes(absicht)) return o.art === 'nachbar' ? 'fehler.nachbarFriedlich' : 'fehler.keinZiel';
  if ((absicht === 'ueberfall' || absicht === 'erobern') && imFrieden(st, zielId)) return 'fehler.frieden';
  if (mannschaft < mindestens) return 'fehler.zuWenigMannschaft';
  const begleiter = [...new Set(ware.begleiter ?? [])].filter((id) => id !== schiffId);
  for (const id of begleiter) if (st.schiffe.find((x) => x.id === id)?.zustand !== 'daheim') return 'fehler.schiffNichtDa';
  if (begleiter.length && (absicht === 'siedeln' || absicht === 'kundschaft')) return 'fehler.keineFlotte';
  if (mannschaft > (an('schiffsarten') ? platzFuerMann(d, st, [schiffId, ...begleiter]) : r.mannschaftHoechstens * (1 + begleiter.length))) return 'fehler.zuVielMannschaft';
  if (mannschaft > Math.floor(st.krieger)) return 'fehler.zuWenigKrieger';
  const anf = anfuehrerNach(st, ware.anfuehrer);
  if (ware.anfuehrer !== undefined && an('anfuehrer') && (!anf || anf.schiff !== undefined)) return 'fehler.anfuehrerNichtDa';
  const dauer = fahrtDauer(d, st, zielId, anf?.id);
  if (absicht === 'siedeln') {
    siedler = Math.floor(siedler);
    const sr = d.regeln.siedeln;
    const platz = (o.platz ?? 0) - (st.siedlungen[zielId]?.leute ?? 0);
    if (platz < 1) return 'fehler.siedlungVoll';
    if (siedler < 1) return 'fehler.keineSiedler';
    if (!st.siedlungen[zielId] && siedler < (o.mindestSiedler ?? 1)) return 'fehler.zuWenigSiedler';
    if (siedler > artWerte(d, s.art).siedler) return 'fehler.zuVieleSiedler';
    if (siedler > Math.floor(st.leute)) return 'fehler.zuWenigLeute';
    const nahrung = siedlerNahrung(d, siedler);
    if (nahrung > st.nahrung) return 'fehler.zuWenigNahrung';
    st.leute -= siedler;
    st.nahrung -= nahrung;
    s.auftrag = { art: 'siedeln', ziel: zielId, abfahrt: st.jetzt, ankunft: st.jetzt + dauer, dauer, siedler };
  } else if (absicht === 'erobern') {
    const g = Math.floor(ware.garnison ?? 0);
    const kosten = d.regeln.staedte.kostenSilberProStaerke * (o.staerke ?? 1);
    if (g < mindestGarnison(d, zielId)) return 'fehler.garnisonZuKlein';
    if (g > mannschaft - r.mannschaftMindestens) return 'fehler.garnisonZuGross';
    if (st.silber < kosten) return 'fehler.zuWenigSilber';
    st.silber -= kosten;
    s.auftrag = { art: 'ueberfall', ziel: zielId, abfahrt: st.jetzt, ankunft: st.jetzt + dauer, dauer, garnison: g, ...(ware.selbst ? { selbst: true } : {}) };
  } else if (absicht === 'verstaerken') {
    s.auftrag = { art: 'verstaerken', ziel: zielId, abfahrt: st.jetzt, ankunft: st.jetzt + dauer, dauer };
  } else if (absicht !== 'handel') {
    s.auftrag = { art: absicht, ziel: zielId, abfahrt: st.jetzt, ankunft: st.jetzt + dauer, dauer, ...(absicht === 'ueberfall' && ware.selbst ? { selbst: true } : {}) };
  } else {
    const grund = kannHandeln(d, st, zielId);
    if (grund) return grund;
    silber = Math.max(0, Math.floor(silber));
    const verkaufen: Record<string, number> = {};
    for (const [w, n] of Object.entries(ware.verkaufen ?? {})) if (Math.floor(n) > 0) verkaufen[w] = Math.floor(n);
    const kaufen = ware.kaufen === undefined ? 'eisen' : ware.kaufen;
    const menge = Object.values(verkaufen).reduce((x, y) => x + y, 0);
    if (silber <= 0 && menge === 0) return 'fehler.nichtsZumHandeln';
    if (silber > Math.floor(st.silber)) return 'fehler.zuWenigSilber';
    if (menge > (an('schiffsarten') ? platzFuerLadung(d, st, { ...s, verband: begleiter }) : r.ladung * (1 + begleiter.length))) return 'fehler.zuVielLadung';
    for (const [w, n] of Object.entries(verkaufen)) {
      const da = w === 'eisen' ? Math.floor(st.eisen) : st.lager[w] ?? 0;
      if (n > da) return 'fehler.zuWenigWare';
    }
    if (kaufen && !wirdAngeboten(d, zielId, kaufen)) return 'fehler.wareNichtDa';
    for (const [w, n] of Object.entries(verkaufen)) {
      if (w === 'eisen') st.eisen -= n;
      else { st.lager[w] -= n; if (st.lager[w] <= 0) delete st.lager[w]; }
    }
    st.silber -= silber;
    s.auftrag = { art: 'handel', ziel: zielId, abfahrt: st.jetzt, ankunft: st.jetzt + dauer, dauer, silber, verkaufen, kaufen };
  }
  st.krieger -= mannschaft;
  s.mannschaft = mannschaft;
  s.zustand = 'hinfahrt';
  if (begleiter.length) {
    s.verband = begleiter;
    for (const id of begleiter) st.schiffe.find((x) => x.id === id)!.zustand = 'verband';
  }
  anBord(st, anf?.id, s.id);
  st.fahrten++;
  return null;
}

export function kriegerAusruesten(d: Daten, st: Spielstand, anzahl: number, mitSchwertern = false): string | null {
  anzahl = Math.floor(anzahl);
  if (anzahl <= 0) return 'fehler.keineAnzahl';
  if (anzahl > Math.floor(st.leute)) return 'fehler.zuWenigLeute';
  if (mitSchwertern) {
    // Fränkische Schwerter ersetzen das Eisen: ein Schwert pro Mann
    if (anzahl > (st.lager.schwerter ?? 0)) return 'fehler.zuWenigSchwerter';
    st.lager.schwerter -= anzahl;
    if (st.lager.schwerter <= 0) delete st.lager.schwerter;
    st.leute -= anzahl;
    st.krieger += anzahl;
    return null;
  }
  const kosten = Math.ceil(anzahl * d.regeln.wirtschaft.eisenProKrieger * d.volk.ausruestungKosten);
  if (kosten > st.eisen) return 'fehler.zuWenigEisen';
  st.eisen -= kosten;
  st.leute -= anzahl;
  st.krieger += anzahl;
  return null;
}

/** Ein Schiff im Hafen, das für ein Schiff dieser Art Platz machen kann (es wird verkauft). */
export function ersetzbar(d: Daten, st: Spielstand, art: Schiffsart, schiffId?: number): Schiff | undefined {
  if (!an('schiffsarten')) return undefined;
  return st.schiffe.find((x) => x.zustand === 'daheim' && (x.art ?? 'karve') !== art && (schiffId === undefined || x.id === schiffId));
}

/** Erlös für ein Schiff, das für ein neues Platz macht */
export function ersetzenErloes(d: Daten, s: Schiff): number {
  return Math.floor(artWerte(d, s.art).kosten.silber * d.regeln.schiffsarten.ersetzenErloes);
}

/** ersetzen: Nummer eines Schiffs im Hafen, das verkauft wird, wenn kein Platz mehr frei ist. */
export function kannSchiffBauen(d: Daten, st: Spielstand, art: Schiffsart = 'karve', ersetzen?: number): string | null {
  const r = artWerte(d, art);
  const alt = ersetzen !== undefined ? ersetzbar(d, st, art, ersetzen) : undefined;
  if (ersetzen !== undefined && !alt) return 'fehler.schiffNichtDa';
  if (!alt && st.schiffe.length >= hoechstensSchiffe(d, st)) return 'fehler.genugSchiffe';
  if (st.silber < r.kosten.silber) return 'fehler.zuWenigSilber';
  if (st.eisen < r.kosten.eisen) return 'fehler.zuWenigEisen';
  if (st.leute < r.kosten.leute) return 'fehler.zuWenigLeute';
  return null;
}

/** Name für ein neues Schiff, den gerade kein eigenes Schiff trägt (sonst mit Zahl: „Seewolf II“). */
export function neuerSchiffsName(d: Daten, st: Spielstand): string {
  const namen = d.volk.schiffsnamen;
  const belegt = new Set(st.schiffe.map((s) => s.name));
  const frei = [...namen.slice((st.naechsteSchiffNr - 1) % namen.length), ...namen].find((n) => !belegt.has(n));
  if (frei) return frei;
  const grund = namen[(st.naechsteSchiffNr - 1) % namen.length];
  const zahl = ['II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
  return zahl.map((z) => `${grund} ${z}`).find((n) => !belegt.has(n)) ?? `${grund} ${st.naechsteSchiffNr}`;
}

export function schiffBauen(d: Daten, st: Spielstand, art: Schiffsart = 'karve', ersetzen?: number): string | null {
  const grund = kannSchiffBauen(d, st, art, ersetzen);
  if (grund) return grund;
  const r = artWerte(d, art);
  const alt = ersetzen !== undefined ? ersetzbar(d, st, art, ersetzen) : undefined;
  if (alt) {
    st.silber += ersetzenErloes(d, alt);
    st.schiffe = st.schiffe.filter((x) => x !== alt);
  }
  st.silber -= r.kosten.silber;
  st.eisen -= r.kosten.eisen;
  st.leute -= r.kosten.leute;
  const s = leeresSchiff(st.naechsteSchiffNr, neuerSchiffsName(d, st), 'imBau');
  st.naechsteSchiffNr++;
  if (art !== 'karve' && an('schiffsarten')) s.art = art;
  s.bauFertig = st.jetzt + r.bauzeitStunden * STUNDE;
  st.schiffe.push(s);
  return null;
}

/** Verkauft Waren aus dem Lager auf dem kleinen Markt in Lejre (sofort, aber billig). */
export function daheimVerkaufen(st: Spielstand, ware: string, menge: number): string | null {
  menge = Math.floor(menge);
  if (menge <= 0) return 'fehler.keineAnzahl';
  if (menge > (st.lager[ware] ?? 0)) return 'fehler.zuWenigWare';
  st.lager[ware] -= menge;
  if (st.lager[ware] <= 0) delete st.lager[ware];
  st.silber += Math.floor(menge * lejrePreis(ware));
  return null;
}

/** Verkauft Eisen auf dem kleinen Markt daheim (sofort, aber billig). Für Völker mit viel eigenem Eisen. */
export function eisenVerkaufen(st: Spielstand, menge: number): string | null {
  menge = Math.floor(menge);
  if (!an('eisenDaheim')) return 'fehler.keinZiel';
  if (menge <= 0) return 'fehler.keineAnzahl';
  if (menge > Math.floor(st.eisen)) return 'fehler.zuWenigEisen';
  st.eisen -= menge;
  st.silber += Math.floor(menge * eisenDaheimPreis());
  return null;
}

/** Silber pro Eisen beim Verkauf daheim (regeln.json wirtschaft.eisenDaheimSilber, sonst der kleine Markt daheim). */
export function eisenDaheimPreis(): number {
  return (regelnRoh.wirtschaft as { eisenDaheimSilber?: number }).eisenDaheimSilber ?? lejrePreis('eisen');
}

/** Wie sich die Nahrung gerade je Stunde ändert (wie in wirtschaften, ohne Wachstum mitzuzählen). */
export function nahrungProStunde(d: Daten, st: Spielstand): number {
  const w = d.regeln.wirtschaft;
  let n = st.leute * w.nahrungProBauerProStunde - bevoelkerung(st) * w.nahrungVerbrauchProKopfProStunde;
  for (const sd of Object.values(st.siedlungen)) n += sd.leute * d.regeln.siedeln.nahrungProKopfProStunde;
  const bonus = new Set((an('laender') ? beherrschteLaender(st) : []).flatMap((l) => l.orte));
  for (const [id, b] of Object.entries(st.besitz)) {
    const e = d.regeln.staedte.ertragProStaerkeProStunde[b.schwerpunkt] as { nahrung?: number };
    n += (e.nahrung ?? 0) * (ort(d, id).staerke ?? 1) * (bonus.has(id) ? 1 + laenderDaten.ertragBonus : 1);
  }
  return n;
}
