// Spielt jedes Volk 30 Spieltage mit einer einfachen, vernünftigen Spielweise durch
// und gibt Kennzahlen aus. Prüft grob: kein Absturz, keine kaputten Zahlen, Fortschritt vorhanden.
// Ausgabe ansehen: npx vitest run tests/durchspielen.test.ts
import { afterAll, describe, expect, it } from 'vitest';
import { type Daten, datenFuer, ort, VOELKER } from '../src/core/daten';
import {
  absichtenFuer, aktuelleBeute, bevoelkerung, fahrtDauer, hoechstensSchiffe, kannHandeln, kannSchiffBauen, kriegerAusruesten, losfahren,
  mindestGarnison, neuesSpiel, schiffBauen, siedlerNahrung, type Spielstand, verteidigung, vorspulen,
} from '../src/core/regeln';
import { entscheiden, imFrieden, kannWaehlen, offeneEntscheidung } from '../src/core/ereignisse';
import { anwerben, anwerbKosten, freieAnfuehrer, hoechstensAnfuehrer } from '../src/core/anfuehrer';
import { angebot, basis, istMarkt, kaufpreis, lagerBelegt, verkaufspreis } from '../src/core/handel';
import { rang } from '../src/core/titel';
import warenDaten from '../src/data/waren.json';
import { zahlChance } from '../src/core/schutzgeld';

const START = Date.UTC(2026, 11, 26, 8, 0);
const STD = 3_600_000, TAG = 24 * STD;

type Spielweise = 'gemischt' | 'raub' | 'handel';

export interface Kennzahlen {
  volk: string; weise: Spielweise; seed: number;
  silber: number; silberVerdient: number; leute: number; krieger: number; volkGesamt: number; schiffe: number; eisen: number; nahrung: number;
  siege: number; knapp: number; verloren: number; schiffeVerloren: number; handel: number; handelErloes: number; schutzgeld: number;
  besitz: number; siedlungen: number; titel: number; saga: number; ruhm: number; ereignisse: number; anfuehrer: number;
  tagErsterBesitz: number | null; tagErsterTitel: number | null;
  /** Woher das Silber kam */
  ausBeute: number; ausSchutzgeld: number; ausSaga: number; ausHandel: number;
  tag7: { silber: number; volk: number; schiffe: number; ruhm: number } | null;
  blicke: number;
}

/** Alles, was man hat, in Silber: Kasse, Lager, Ladung und Handelsgeld unterwegs */
function vermoegen(st: Spielstand): number {
  let v = st.silber;
  for (const [w, n] of Object.entries(st.lager)) v += n * basis(w);
  for (const s of st.schiffe) {
    v += s.ladung.silber;
    for (const [w, n] of Object.entries(s.waren)) v += n * basis(w);
    if (s.auftrag?.art === 'handel' && s.zustand === 'hinfahrt') {
      v += s.auftrag.silber;
      for (const [w, n] of Object.entries(s.auftrag.verkaufen)) v += n * basis(w);
    }
  }
  return v;
}

/** Wert einer Ladung in Silber (grob) */
function beuteWert(d: Daten, st: Spielstand, id: string, platz: number): number {
  const o = ort(d, id);
  const a = aktuelleBeute(d, st, id);
  let rest = platz, wert = 0;
  const nimm = (menge: number, preis: number) => { const n = Math.min(rest, Math.floor(menge * a)); rest -= n; wert += n * preis; };
  nimm(o.beute!.silber, 1);
  nimm(o.beute!.eisen, 2.5);
  for (const [w, n] of Object.entries(o.beuteWaren ?? {})) nimm(n, basis(w) * 0.8);
  nimm(o.beute!.nahrung, 0.2);
  return wert;
}

/** Bester Ort, um eine Ware zu verkaufen (Silber pro Teil) */
function besterVerkauf(d: Daten, st: Spielstand, ware: string): { id: string; preis: number } | null {
  let best: { id: string; preis: number } | null = null;
  for (const o of d.orte) {
    if (o.art !== 'ort' && o.art !== 'nachbar') continue;
    if (!istMarkt(o) || !d.wege[`${d.heimat}>${o.id}`] || kannHandeln(d, st, o.id)) continue;
    if (ware !== 'eisen' && !o.waren?.[ware]) continue;
    const p = verkaufspreis(d, st.markt, o.id, ware, st.jetzt);
    if (!best || p > best.preis) best = { id: o.id, preis: p };
  }
  return best;
}

function spielzug(d: Daten, st: Spielstand, weise: Spielweise, z: Kennzahlen): void {
  // 1. Ereignis: erste Möglichkeit, die geht
  const e = offeneEntscheidung(st);
  if (e) {
    const w = e.wahl.find((m) => !kannWaehlen(st, m)) ?? e.wahl[e.wahl.length - 1];
    const r = entscheiden(d, st, w.id);
    if (typeof r !== 'string') z.ereignisse++;
  }
  const eisenProMann = d.regeln.wirtschaft.eisenProKrieger * d.volk.ausruestungKosten;
  // 2. Schiff bauen, wenn es geht und Silber übrig ist
  if (weise !== 'handel' || st.schiffe.length < 3) {
    if (!kannSchiffBauen(d, st) && st.silber > d.regeln.schiff.kosten.silber + 100) schiffBauen(d, st);
  }
  // Freies Land zum Besiedeln
  const sd = weise === 'handel' ? undefined : d.orte.find((o) => o.art === 'siedlung' && d.wege[`${d.heimat}>${o.id}`] && (o.platz ?? 0) - (st.siedlungen[o.id]?.leute ?? 0) >= 20
    && (st.siedlungen[o.id] || (o.mindestSiedler ?? 1) <= 40));
  // 3. Ausrüsten: 20 Bauern bleiben daheim (und 40 Siedler, solange es freies Land gibt)
  if (weise !== 'handel') {
    // Eisen für das nächste Schiff zurücklegen
    const rueck = st.schiffe.length < hoechstensSchiffe(d, st) ? d.regeln.schiff.kosten.eisen : 0;
    const n = Math.min(Math.floor(st.leute - 20 - (sd ? 40 : 0) - (rueck ? d.regeln.schiff.kosten.leute : 0)), Math.floor((st.eisen - rueck) / eisenProMann));
    if (n > 0) kriegerAusruesten(d, st, n);
    if ((st.lager.schwerter ?? 0) > 0 && st.leute > 21) kriegerAusruesten(d, st, Math.min(st.lager.schwerter, Math.floor(st.leute - 20)), true);
  }
  // 4. Anführer anwerben, wenn reich
  const af = st.anfuehrer;
  if (af && af.liste.length < hoechstensAnfuehrer(st) && af.bewerber.length) {
    const b = af.bewerber[0];
    if (st.silber > anwerbKosten(b) + 400) anwerben(st, b.id);
  }
  // 5. Schiffe losschicken
  for (const s of st.schiffe.filter((x) => x.zustand === 'daheim')) {
    if (s.zustand !== 'daheim') continue;
    const frei = freieAnfuehrer(st)[0]?.id;
    const daheim = st.schiffe.filter((x) => x.zustand === 'daheim' && x.id !== s.id).map((x) => x.id);
    // Siedeln, wenn viele Leute da sind
    if (sd && st.leute >= 60 && st.krieger >= 5) {
      if (st.nahrung > siedlerNahrung(d, 40) + 100 && !losfahren(d, st, s.id, sd.id, 'siedeln', 5, 0, 40)) continue;
    }
    // Handeln: Eisen für die Dänen, Waren aus dem Lager verkaufen, billige Ware mitbringen
    const handelZiel = (): boolean => {
      const ware = Object.keys(st.lager).find((w) => (st.lager[w] ?? 0) >= 30);
      const crew = Math.min(10, Math.floor(st.krieger));
      if (crew < 5) return false;
      if (ware) {
        const ziel = besterVerkauf(d, st, ware);
        if (ziel && ziel.preis > basis(ware)) {
          const menge = Math.min(st.lager[ware], d.regeln.schiff.ladung);
          if (!losfahren(d, st, s.id, ziel.id, 'handel', crew, 0, 0, { verkaufen: { [ware]: menge }, kaufen: null, anfuehrer: frei })) return true;
        }
      }
      const brauchtEisen = weise !== 'handel' && st.eisen < 60 && st.leute > 25;
      // Lohnendster Einkauf: billig hier, teuer anderswo (Gewinn je Stunde Fahrt)
      let best: { id: string; ware: string; wert: number; geld: number } | null = null;
      const k = warenDaten.markt.druckProTeil;
      for (const o of d.orte) {
        if ((o.art !== 'ort' && o.art !== 'nachbar') || !d.wege[`${d.heimat}>${o.id}`] || kannHandeln(d, st, o.id)) continue;
        for (const w of angebot(d, o.id)) {
          if (brauchtEisen ? w !== 'eisen' : w === 'eisen') continue;
          const kp = kaufpreis(d, st.markt, o.id, w, st.jetzt);
          const vk = w === 'eisen' ? 2.5 * 1.5 : (besterVerkauf(d, st, w)?.preis ?? 0);
          const h = fahrtDauer(d, st, o.id) / STD;
          // Beste Menge: Viel auf einmal treibt den Preis
          let gewinn = 0, menge = 0;
          for (let n = 50; n <= d.regeln.schiff.ladung; n += 50) {
            const g = n * (vk * Math.exp((-n * k) / 2) - kp * Math.exp((n * k) / 2));
            if (g > gewinn) { gewinn = g; menge = n; }
          }
          if (brauchtEisen) { menge = Math.min(d.regeln.schiff.ladung, Math.floor(st.silber / kp / 1.5)); gewinn = menge; }
          const wert = gewinn / (2 * h + 2);
          if (menge > 0 && (!best || wert > best.wert)) best = { id: o.id, ware: w, wert, geld: Math.ceil(menge * kp * Math.exp((menge * k) / 2)) };
        }
      }
      const geld = Math.floor(Math.min(st.silber - 50, best?.geld ?? 0));
      if (best && geld > 50 && best.wert > 0) {
        return !losfahren(d, st, s.id, best.id, 'handel', crew, geld, 0, { kaufen: best.ware, anfuehrer: frei });
      }
      return false;
    };
    if (weise === 'handel') { handelZiel(); continue; }
    if (d.volk.eigenesEisen < 50 && st.eisen < 40 && st.leute > 30 && st.silber > 200 && handelZiel()) continue;
    if (weise === 'gemischt' && lagerBelegt(st.lager) > 200 && handelZiel()) continue;

    // Überfall oder Einnehmen
    const flotte = st.krieger >= 70 ? daheim.slice(0, Math.min(daheim.length, Math.floor(st.krieger / 40) - 1)) : [];
    const mann = Math.min(Math.floor(st.krieger), d.regeln.schiff.mannschaftHoechstens * (1 + flotte.length));
    if (mann < 10) break;
    const kraft = mann * d.volk.kampfStaerke;
    let best: { id: string; wert: number; erobern: boolean } | null = null;
    for (const o of d.orte) {
      if (o.art !== 'ort' || !d.wege[`${d.heimat}>${o.id}`] || st.besitz[o.id]) continue;
      const abs = absichtenFuer(d, o.id, st);
      if (!abs.includes('ueberfall') || imFrieden(st, o.id)) continue;
      const v = verteidigung(d, st, o.id);
      if (kraft < v * 1.4) continue;
      const h = fahrtDauer(d, st, o.id) / STD;
      const wert = beuteWert(d, st, o.id, d.regeln.schiff.ladung * (1 + flotte.length)) / (2 * h + 1);
      const garn = mindestGarnison(d, o.id) + 5;
      const kosten = d.regeln.staedte.kostenSilberProStaerke * (o.staerke ?? 1);
      const erobern = weise === 'gemischt' && abs.includes('erobern') && Object.keys(st.besitz).length < 4 && (o.staerke ?? 1) >= 2
        && mann - garn >= 15 && kraft - garn >= v * 1.5 && st.silber >= kosten + 150;
      const w = wert * (erobern ? 3 : 1);
      if (!best || w > best.wert) best = { id: o.id, wert: w, erobern };
    }
    // Schutzgeld, wenn es sicher klappt und mehr bringt
    if (weise === 'gemischt' && best && !best.erobern) {
      const sg = d.orte.find((o) => o.art === 'ort' && d.wege[`${d.heimat}>${o.id}`] && absichtenFuer(d, o.id, st).includes('schutzgeld')
        && zahlChance(d, st, o.id, mann) >= 0.95 && (o.beute?.silber ?? 0) * aktuelleBeute(d, st, o.id) * 0.5 > best!.wert * 4);
      if (sg && !losfahren(d, st, s.id, sg.id, 'schutzgeld', mann, 0, 0, { begleiter: flotte, anfuehrer: frei })) continue;
    }
    if (!best) { if (weise === 'gemischt') handelZiel(); continue; }
    const garnison = best.erobern ? mindestGarnison(d, best.id) + 5 : undefined;
    const r = losfahren(d, st, s.id, best.id, best.erobern ? 'erobern' : 'ueberfall', mann, 0, 0, { begleiter: flotte, garnison, anfuehrer: frei });
    if (r) throw new Error(`losfahren ${best.id}: ${r}`);
  }
  // 6. Eingenommene Orte: Handel als Schwerpunkt, Ausfall bei starker Garnison
  for (const b of Object.values(st.besitz)) b.schwerpunkt = st.schiffe.length >= hoechstensSchiffe(d, st) ? 'handel' : 'werft';
}

/** Wann der Spieler nachsieht: Stunden des Tages (Standard: viermal am Tag, „ein paar Blicke“) */
export const BLICKE_WENIG = [8, 12, 17, 21];
export const BLICKE_VIEL = [7, 9, 11, 13, 15, 17, 19, 21, 23];

export function durchspielen(volk: string, seed: number, weise: Spielweise, blicke = BLICKE_WENIG, tage = 30): { z: Kennzahlen; st: Spielstand } {
  const d = datenFuer(volk);
  const st = neuesSpiel(d, START, seed);
  const z: Kennzahlen = {
    volk, weise, seed, silber: 0, silberVerdient: 0, leute: 0, krieger: 0, volkGesamt: 0, schiffe: 0, eisen: 0, nahrung: 0,
    siege: 0, knapp: 0, verloren: 0, schiffeVerloren: 0, handel: 0, handelErloes: 0, schutzgeld: 0, besitz: 0, siedlungen: 0, titel: 0,
    saga: 0, ruhm: 0, ereignisse: 0, anfuehrer: 0, tagErsterBesitz: null, tagErsterTitel: null, ausBeute: 0, ausSchutzgeld: 0, ausSaga: 0, ausHandel: 0, tag7: null, blicke: blicke.length,
  };
  let vorher = vermoegen(st);
  const zeiten: number[] = [];
  const tag0 = START - 8 * STD;
  for (let tag = 0; tag < tage; tag++) for (const h of blicke) zeiten.push(tag0 + tag * TAG + h * STD);
  for (const t of zeiten) {
    if (z.tag7 === null && t >= START + 7 * TAG) z.tag7 = { silber: Math.round(st.silber), volk: Math.round(bevoelkerung(st)), schiffe: st.schiffe.length, ruhm: Math.round(st.ruhm) };
    const neu = vorspulen(d, st, t);
    z.silberVerdient += vermoegen(st) - vorher;
    for (const m of neu) {
      if (m.art === 'sieg') { z.siege++; z.ausBeute += m.beute.silber; }
      if (m.art === 'saga' || m.art === 'titel') z.ausSaga += m.silber;
      if (m.art === 'knapp') z.knapp++;
      if (m.art === 'totalverlust') { z.verloren++; z.schiffeVerloren++; }
      if (m.art === 'handel') { z.handel++; z.handelErloes += m.erloes; }
      if (m.art === 'schutzgeld') { z.schutzgeld++; z.ausSchutzgeld += m.silber; }
      if (m.art === 'eingenommen' && z.tagErsterBesitz === null) z.tagErsterBesitz = Math.round((m.zeit - START) / TAG * 10) / 10;
      if (m.art === 'titel' && z.tagErsterTitel === null) z.tagErsterTitel = Math.round((m.zeit - START) / TAG * 10) / 10;
    }
    for (const k of ['silber', 'leute', 'krieger', 'nahrung', 'eisen', 'ruhm'] as const) {
      if (!Number.isFinite(st[k]) || st[k] < -1e-6) throw new Error(`${volk} Tag ${(t - START) / TAG}: ${k} = ${st[k]}`);
    }
    const h0 = vermoegen(st);
    spielzug(d, st, weise, z);
    vorher = vermoegen(st);
    void h0;
  }
  z.silber = Math.round(st.silber); z.leute = Math.round(st.leute); z.krieger = Math.round(st.krieger);
  z.volkGesamt = Math.round(bevoelkerung(st) + Object.values(st.siedlungen).reduce((a, s) => a + s.leute, 0));
  z.schiffe = st.schiffe.length; z.eisen = Math.round(st.eisen); z.nahrung = Math.round(st.nahrung);
  z.besitz = Object.keys(st.besitz).length; z.siedlungen = Object.keys(st.siedlungen).length;
  z.titel = rang(st); z.saga = st.saga!.erledigt.length; z.ruhm = Math.round(st.ruhm); z.anfuehrer = st.anfuehrer?.liste.length ?? 0;
  z.silberVerdient = Math.round(z.silberVerdient);
  return { z, st };
}

function pruefeZahlen(x: unknown, pfad = 'st'): void {
  if (typeof x === 'number') {
    if (!Number.isFinite(x)) throw new Error(`${pfad} ist ${x}`);
  } else if (x && typeof x === 'object') {
    for (const [k, v] of Object.entries(x)) pruefeZahlen(v, `${pfad}.${k}`);
  }
}

describe('Durchspielen: 30 Tage je Volk', () => {
  const alle: Kennzahlen[] = [];
  for (const v of VOELKER) {
    it(`${v.name}: läuft 30 Tage ohne Fehler und kommt voran`, () => {
      for (const seed of [1, 2]) {
        const { z, st } = durchspielen(v.id, seed, 'gemischt');
        alle.push(z);
        pruefeZahlen(st);
        for (const k of ['silber', 'leute', 'krieger', 'nahrung', 'eisen', 'ruhm'] as const) expect(st[k]).toBeGreaterThanOrEqual(0);
        for (const s of st.schiffe) expect(s.mannschaft).toBeGreaterThanOrEqual(0);
        expect(new Set(st.schiffe.map((s) => s.name)).size).toBe(st.schiffe.length); // keine zwei Schiffe mit gleichem Namen
        expect(z.siege).toBeGreaterThan(10);
        expect(z.schiffe).toBeGreaterThanOrEqual(2);
        expect(z.saga).toBeGreaterThanOrEqual(5);
        expect(z.titel).toBeGreaterThanOrEqual(1);
        expect(z.volkGesamt).toBeGreaterThan(100);
        expect(z.silberVerdient).toBeGreaterThan(1000);
      }
      // Vergleich: nur Überfälle und nur Handel
      for (const [weise, blicke] of [['gemischt', BLICKE_VIEL], ['raub', BLICKE_WENIG], ['handel', BLICKE_WENIG]] as const) {
        const { z, st } = durchspielen(v.id, 1, weise, [...blicke]);
        alle.push(z);
        pruefeZahlen(st);
        expect(z.silberVerdient).toBeGreaterThan(0);
      }
    });
  }
  afterAll(() => {
    console.table(alle.map((z) => ({
      volk: z.volk, weise: z.weise, blicke: z.blicke, seed: z.seed, t7silber: z.tag7?.silber, t7volk: z.tag7?.volk, t7ruhm: z.tag7?.ruhm, t7schiffe: z.tag7?.schiffe, silber: z.silber, verdient: z.silberVerdient, volkGes: z.volkGesamt, krieger: z.krieger,
      schiffe: z.schiffe, siege: z.siege, knapp: z.knapp, totalverl: z.verloren, handel: z.handel, hErl: z.handelErloes, schutzg: z.schutzgeld, ausBeute: z.ausBeute, ausSchutz: z.ausSchutzgeld, ausSaga: z.ausSaga,
      besitz: z.besitz, siedl: z.siedlungen, titel: z.titel, tagTitel1: z.tagErsterTitel, tagBesitz1: z.tagErsterBesitz, saga: z.saga, ruhm: z.ruhm, ereign: z.ereignisse,
    })));
  });
});
