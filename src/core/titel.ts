// Titel als Langzeitziel: Häuptling → Herse → Jarl → König → König über das Meer, dann endlos weiter.
// Ein Titel bleibt, auch wenn der Ruhm später verblasst. Keine Anzeige, nur Rechnen.
import daten from '../data/titel.json';
import { an } from './schalter';
import { beherrschteLaender, bevoelkerung, LAENDER, type Meldung, type Spielstand } from './regeln';

export const TITEL = daten.titel;
export interface Bedingung { ruhm: number; volk: number; besitz: number; laender: number }
export interface TitelStufe extends Bedingung { id: string; /** Ehre nach dem letzten Titel (0 = keine) */ ehre: number; schiffe: number; anfuehrer: number; silber: number }

/** Titel Nummer rang (0 = Häuptling). Über den letzten hinaus geht es endlos weiter. */
export function titelStufe(rang: number): TitelStufe {
  const letzter = TITEL.length - 1;
  if (rang <= letzter) return { ...TITEL[rang], ehre: 0 };
  const n = rang - letzter, l = TITEL[letzter], w = daten.weiter;
  return {
    id: l.id, ehre: n, schiffe: 0, anfuehrer: 0, silber: w.silber,
    ruhm: l.ruhm + w.ruhm * n, volk: l.volk + w.volk * n, besitz: l.besitz + w.besitz * n,
    laender: Math.min(LAENDER.length, l.laender + w.laender * n),
  };
}

export function rang(st: Spielstand): number {
  return an('titel') ? st.titel ?? 0 : 0;
}

/** Was man gerade hat (zum Vergleich mit den Bedingungen) */
export function titelStand(st: Spielstand): Bedingung {
  const siedler = Object.values(st.siedlungen ?? {}).reduce((a, s) => a + s.leute, 0);
  return {
    ruhm: st.ruhm,
    volk: bevoelkerung(st) + siedler,
    besitz: Object.keys(st.besitz ?? {}).length + Object.keys(st.siedlungen ?? {}).length,
    laender: beherrschteLaender(st).length,
  };
}

/** Was bis zum nächsten Titel fehlt (nur die Werte, die noch nicht reichen). */
export function wasFehlt(st: Spielstand): Partial<Bedingung> {
  const ziel = titelStufe(rang(st) + 1), ist = titelStand(st);
  const fehlt: Partial<Bedingung> = {};
  for (const k of ['ruhm', 'volk', 'besitz', 'laender'] as const) if (ist[k] < ziel[k]) fehlt[k] = Math.ceil(ziel[k] - ist[k]);
  return fehlt;
}

/** Vorteile aller bisher erreichten Titel zusammen */
export function titelVorteil(st: Spielstand): { schiffe: number; anfuehrer: number } {
  const v = { schiffe: 0, anfuehrer: 0 };
  for (let i = 1; i <= rang(st); i++) { const t = titelStufe(i); v.schiffe += t.schiffe; v.anfuehrer += t.anfuehrer; }
  return v;
}

/** Aufsteigen, wenn alles reicht. Gibt Meldungen aus und zahlt den Lohn. */
export function titelPruefen(st: Spielstand, neu: Meldung[]): void {
  if (!an('titel')) return;
  st.titel ??= 0;
  for (let i = 0; i < 100; i++) {
    const ziel = titelStufe(st.titel + 1), ist = titelStand(st);
    if (ist.ruhm < ziel.ruhm || ist.volk < ziel.volk || ist.besitz < ziel.besitz || ist.laender < ziel.laender) break;
    st.titel++;
    st.silber += ziel.silber;
    neu.push({ zeit: st.jetzt, art: 'titel', rang: st.titel, silber: ziel.silber });
  }
  reichPruefen(st, neu);
}

// ---------- Das große Ziel ----------

/** Rang des Titels, mit dem man gewonnen hat (-1: kein Ziel) */
export const ZIEL_RANG = TITEL.findIndex((x) => x.id === daten.ziel);

export function zielAn(): boolean {
  return an('reichsziel') && an('titel') && ZIEL_RANG > 0;
}

/** Fortschritt zum großen Ziel: je Bedingung, was man hat und was gebraucht wird */
export function zielFortschritt(st: Spielstand): { art: keyof Bedingung; ist: number; soll: number }[] {
  const ziel = titelStufe(ZIEL_RANG), ist = titelStand(st);
  return (['ruhm', 'volk', 'besitz', 'laender'] as const).filter((k) => ziel[k] > 0).map((k) => ({ art: k, ist: Math.floor(ist[k]), soll: ziel[k] }));
}

/** Ziel erreicht? Dann einmal festhalten, was man geschafft hat. Das Spiel geht danach weiter. */
function reichPruefen(st: Spielstand, neu: Meldung[]): void {
  if (!zielAn() || st.reichsieg || (st.titel ?? 0) < ZIEL_RANG) return;
  st.reichsieg = {
    zeit: st.jetzt, dauer: Math.max(0, st.jetzt - (st.beginn ?? st.jetzt)),
    siege: st.saga?.siege ?? 0, saga: st.saga?.erledigt.length ?? 0,
    besitz: Object.keys(st.besitz).length + Object.keys(st.siedlungen).length,
    laender: beherrschteLaender(st).map((l) => l.id), volk: Math.floor(titelStand(st).volk), schiffe: st.schiffe.length,
  };
  neu.push({ zeit: st.jetzt, art: 'reichsieg' });
}
