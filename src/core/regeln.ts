// Die Spielregeln. Hier gibt es keine Anzeige, nur Rechnen.
// Alles hängt nur vom Spielstand und der Spielzeit ab, damit das Nachrechnen
// nach langer Abwesenheit genau dasselbe ergibt wie das Zuschauen.
import { type Beute, type Daten, ort, weg } from './daten';
import { weglaengeKm } from './geo';

const STUNDE = 3_600_000;
const TAG = 24 * STUNDE;
const SCHRITT = 10 * 60_000; // höchstens 10 Minuten am Stück rechnen

export type Auftrag =
  | { art: 'ueberfall' | 'kundschaft'; ziel: string; abfahrt: number; ankunft: number; dauer: number }
  | { art: 'handel'; ziel: string; abfahrt: number; ankunft: number; dauer: number; silber: number }
  | { art: 'siedeln'; ziel: string; abfahrt: number; ankunft: number; dauer: number; siedler: number };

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
  /** Was man zuletzt über die Verteidigung weiß, und wann man es erfahren hat. */
  wissen: { schaetzung: Exclude<Schaetzung, 'unbekannt'>; zeit: number } | null;
  /** Bis dahin handelt der Ort nicht mit dir, weil du ihn überfallen hast. */
  handelsSperreBis: number;
}

export type Meldung =
  | { zeit: number; art: 'sieg'; schiff: string; ziel: string; verluste: number; beute: Beute }
  | { zeit: number; art: 'knapp'; schiff: string; ziel: string; verluste: number; ueberlebende: number }
  | { zeit: number; art: 'totalverlust'; schiff: string; ziel: string; mannschaft: number }
  | { zeit: number; art: 'handel'; schiff: string; ziel: string; eisen: number; silber: number }
  | { zeit: number; art: 'handelAbgelehnt'; schiff: string; ziel: string; silber: number }
  | { zeit: number; art: 'kundschaft'; schiff: string; ziel: string; schaetzung: Exclude<Schaetzung, 'unbekannt'> }
  | { zeit: number; art: 'heimkehr'; schiff: string; mannschaft: number; ladung: Beute }
  | { zeit: number; art: 'schiffFertig'; schiff: string }
  | { zeit: number; art: 'siedlung'; schiff: string; ziel: string; siedler: number; neu: boolean };

/** Eine eigene Siedlung auf freiem Land (Färöer, Island, Dublin). */
export interface Siedlung { leute: number }

export interface Spielstand {
  version: 2;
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
  /** Wie bekannt der Häuptling ist. Lockt freiwillige Krieger an. */
  ruhm: number;
  fahrten: number;
  naechsteSchiffNr: number;
  meldungen: Meldung[];
}

export function neuesSpiel(d: Daten, jetzt: number, seed = Math.floor(Math.random() * 2 ** 31)): Spielstand {
  const s = d.volk.start;
  const st: Spielstand = {
    version: 2, seed, wuerfe: 0, jetzt,
    leute: s.leute, krieger: s.krieger, nahrung: s.nahrung, eisen: s.eisen, silber: s.silber,
    schiffe: [leeresSchiff(1, d.volk.schiffsnamen[0], 'daheim')],
    ziele: {}, siedlungen: {}, ruhm: 0, fahrten: 0, naechsteSchiffNr: 2, meldungen: [],
  };
  return ergaenzen(d, st);
}

/** Ergänzt einen älteren Spielstand um neue Orte und Siedlungen, damit er weiterläuft. */
export function ergaenzen(d: Daten, st: Spielstand): Spielstand {
  st.siedlungen ??= {};
  st.ruhm ??= 0;
  for (const o of d.orte) {
    if ((o.art === 'ort' || o.art === 'nachbar') && !st.ziele[o.id]) {
      st.ziele[o.id] = { anteil: 1, wachsamkeit: 0, seit: st.jetzt, wissen: null, handelsSperreBis: 0 };
    }
  }
  return st;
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

/** Was der Spieler über die Verteidigung weiß (kann veraltet sein). */
export function schaetzung(st: Spielstand, zielId: string): { schaetzung: Schaetzung; alterMs: number } {
  const w = st.ziele[zielId].wissen;
  return w ? { schaetzung: w.schaetzung, alterMs: st.jetzt - w.zeit } : { schaetzung: 'unbekannt', alterMs: 0 };
}

function erkunden(d: Daten, st: Spielstand, zielId: string, zeit: number): Exclude<Schaetzung, 'unbekannt'> {
  const v = verteidigung(d, st, zielId, zeit);
  const g = d.regeln.kundschaft.schaetzungGrenzen;
  const s = v < g.schwach ? 'schwach' : v < g.mittel ? 'mittel' : 'stark';
  st.ziele[zielId].wissen = { schaetzung: s, zeit };
  return s;
}

export function kannHandeln(d: Daten, st: Spielstand, zielId: string): string | null {
  if (!ort(d, zielId).handel) return 'fehler.keinMarkt';
  if (st.ziele[zielId].handelsSperreBis > st.jetzt) return 'fehler.handelGesperrt';
  return null;
}

function mannschaftUnterwegs(st: Spielstand): number {
  return st.schiffe.reduce((a, s) => {
    if (s.zustand !== 'hinfahrt' && s.zustand !== 'heimfahrt') return a;
    const siedler = s.zustand === 'hinfahrt' && s.auftrag?.art === 'siedeln' ? s.auftrag.siedler : 0;
    return a + s.mannschaft + siedler;
  }, 0);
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
  // Ruhm verblasst langsam. Solange er da ist, schließen sich freie Krieger mit eigenen Waffen an.
  const ru = d.regeln.ruhm;
  const k = ru.abbauProTag / 24;
  const ruhmSumme = k > 0 ? (st.ruhm * (1 - Math.exp(-k * h))) / k : st.ruhm * h;
  st.ruhm *= Math.exp(-k * h);
  const zulauf = Math.min((ruhmSumme * ru.kriegerProRuhmProTag) / 24, Math.max(0, w.hoechstensLeute - alle - plus));
  const mittel = alle + plus / 2 + zulauf / 2;
  const bauern = st.leute + plus / 2;
  st.nahrung += (bauern * w.nahrungProBauerProStunde - mittel * w.nahrungVerbrauchProKopfProStunde) * h;
  st.nahrung = Math.max(0, Math.min(w.nahrungLager, st.nahrung));
  st.leute += plus;
  st.krieger += zulauf;
  // Steuern: jeder Einwohner zahlt etwas Silber, auch wer gerade auf Fahrt ist.
  st.silber += mittel * w.steuerSilberProKopfProStunde * h;
  st.eisen += ((w.grundEisenProStunde * d.volk.eigenesEisen) / 100) * h;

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
    } else if (s.auftrag!.art === 'siedeln') {
      siedeln(d, st, s, neu);
    } else if (s.auftrag!.art === 'kundschaft') {
      const a = s.auftrag!;
      neu.push({ zeit: a.ankunft, art: 'kundschaft', schiff: s.name, ziel: a.ziel, schaetzung: erkunden(d, st, a.ziel, a.ankunft) });
      zurueckSchicken(s);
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
    // Das Schiff fasst eine feste Menge. Zuerst Silber, dann Eisen, dann Nahrung.
    let platz = d.regeln.schiff.ladung;
    const nimm = (menge: number) => { const n = Math.min(platz, Math.floor(menge * beuteAnteil)); platz -= n; return n; };
    const silber = nimm(voll.silber), eisen = nimm(voll.eisen), nahrung = nimm(voll.nahrung);
    s.ladung = { silber, nahrung, eisen };
    const gesamt = voll.silber + voll.eisen + voll.nahrung;
    genommen = gesamt > 0 ? (silber + eisen + nahrung) / gesamt : beuteAnteil;
    neu.push({ zeit, art: 'sieg', schiff: s.name, ziel: a.ziel, verluste, beute: { ...s.ladung } });
    st.ruhm += (ort(d, a.ziel).staerke ?? 1) * d.regeln.ruhm.proStaerkeBeiSieg + silber * d.regeln.ruhm.proSilberBeute;
    zurueckSchicken(s);
  } else if (verhaeltnis >= p.knappVerlorenAb) {
    const verluste = Math.min(s.mannschaft, Math.round(s.mannschaft * (0.35 + (1 - verhaeltnis) * 1.2)));
    s.mannschaft -= verluste;
    st.ruhm = Math.max(0, st.ruhm + d.regeln.ruhm.knappVerloren);
    neu.push({ zeit, art: 'knapp', schiff: s.name, ziel: a.ziel, verluste, ueberlebende: s.mannschaft });
    if (s.mannschaft > 0) zurueckSchicken(s);
    else schiffVerlieren(st, s);
  } else {
    st.ruhm = Math.max(0, st.ruhm + d.regeln.ruhm.totalverlust);
    neu.push({ zeit, art: 'totalverlust', schiff: s.name, ziel: a.ziel, mannschaft: s.mannschaft });
    schiffVerlieren(st, s);
  }
  const z = st.ziele[a.ziel];
  z.anteil = Math.max(0, beuteAnteil - genommen);
  z.wachsamkeit = wache + p.wachsamkeitProUeberfall;
  z.seit = zeit;
  z.handelsSperreBis = zeit + p.handelsSperreTage * TAG;
  if (s.mannschaft > 0 && st.schiffe.includes(s)) erkunden(d, st, a.ziel, zeit);
}

function schiffVerlieren(st: Spielstand, s: Schiff): void {
  st.schiffe = st.schiffe.filter((x) => x !== s);
}

function handeln(d: Daten, st: Spielstand, s: Schiff, neu: Meldung[]): void {
  const a = s.auftrag as Extract<Auftrag, { art: 'handel' }>;
  if (st.ziele[a.ziel].handelsSperreBis > a.ankunft) {
    s.ladung = { silber: a.silber, nahrung: 0, eisen: 0 };
    neu.push({ zeit: a.ankunft, art: 'handelAbgelehnt', schiff: s.name, ziel: a.ziel, silber: a.silber });
    zurueckSchicken(s);
    return;
  }
  if (ort(d, a.ziel).art === 'ort') erkunden(d, st, a.ziel, a.ankunft);
  const preis = ort(d, a.ziel).handel!;
  const eisen = Math.floor(a.silber / preis);
  const rest = a.silber - Math.round(eisen * preis);
  s.ladung = { silber: rest, nahrung: 0, eisen };
  neu.push({ zeit: a.ankunft, art: 'handel', schiff: s.name, ziel: a.ziel, eisen, silber: a.silber - rest });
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

// ---------- Befehle des Spielers ----------
// Jeder Befehl gibt null zurück, wenn er geklappt hat, sonst einen Grund (Textschlüssel).

export type Absicht = 'ueberfall' | 'handel' | 'kundschaft' | 'siedeln';

/** Was man an einem Ort tun kann. */
export function absichtenFuer(d: Daten, zielId: string): Absicht[] {
  const o = ort(d, zielId);
  if (o.art === 'siedlung') return ['siedeln'];
  if (o.art === 'nachbar') return ['handel'];
  if (o.art !== 'ort') return [];
  return o.handel ? ['ueberfall', 'handel', 'kundschaft'] : ['ueberfall', 'kundschaft'];
}

/** Nahrung, die Siedler für den Anfang mitnehmen müssen. */
export function siedlerNahrung(d: Daten, siedler: number): number {
  return Math.ceil(siedler * d.regeln.siedeln.nahrungProSiedler);
}

export function losfahren(
  d: Daten, st: Spielstand, schiffId: number, zielId: string, absicht: Absicht, mannschaft: number, silber = 0, siedler = 0,
): string | null {
  const s = st.schiffe.find((x) => x.id === schiffId);
  if (!s || s.zustand !== 'daheim') return 'fehler.schiffNichtDa';
  const o = ort(d, zielId);
  const r = d.regeln.schiff;
  mannschaft = Math.floor(mannschaft);
  const mindestens = absicht === 'kundschaft' ? d.regeln.kundschaft.mannschaftMindestens : r.mannschaftMindestens;
  if (!absichtenFuer(d, zielId).includes(absicht)) return o.art === 'nachbar' ? 'fehler.nachbarFriedlich' : 'fehler.keinZiel';
  if (mannschaft < mindestens) return 'fehler.zuWenigMannschaft';
  if (mannschaft > r.mannschaftHoechstens) return 'fehler.zuVielMannschaft';
  if (mannschaft > Math.floor(st.krieger)) return 'fehler.zuWenigKrieger';
  const dauer = fahrtDauer(d, st, zielId);
  if (absicht === 'siedeln') {
    siedler = Math.floor(siedler);
    const sr = d.regeln.siedeln;
    const platz = (o.platz ?? 0) - (st.siedlungen[zielId]?.leute ?? 0);
    if (platz < 1) return 'fehler.siedlungVoll';
    if (siedler < 1) return 'fehler.keineSiedler';
    if (!st.siedlungen[zielId] && siedler < (o.mindestSiedler ?? 1)) return 'fehler.zuWenigSiedler';
    if (siedler > sr.siedlerProSchiff) return 'fehler.zuVieleSiedler';
    if (siedler > Math.floor(st.leute)) return 'fehler.zuWenigLeute';
    const nahrung = siedlerNahrung(d, siedler);
    if (nahrung > st.nahrung) return 'fehler.zuWenigNahrung';
    st.leute -= siedler;
    st.nahrung -= nahrung;
    s.auftrag = { art: 'siedeln', ziel: zielId, abfahrt: st.jetzt, ankunft: st.jetzt + dauer, dauer, siedler };
  } else if (absicht !== 'handel') {
    s.auftrag = { art: absicht, ziel: zielId, abfahrt: st.jetzt, ankunft: st.jetzt + dauer, dauer };
  } else {
    const grund = kannHandeln(d, st, zielId);
    if (grund) return grund;
    silber = Math.floor(silber);
    if (silber <= 0) return 'fehler.keinSilberGewaehlt';
    if (silber > Math.floor(st.silber)) return 'fehler.zuWenigSilber';
    st.silber -= silber;
    s.auftrag = { art: 'handel', ziel: zielId, abfahrt: st.jetzt, ankunft: st.jetzt + dauer, dauer, silber };
  }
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
