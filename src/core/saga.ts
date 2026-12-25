// Saga: Taten mit Belohnung, die dem Spiel eine Richtung geben.
import sagaDaten from '../data/saga.json';
import { type Daten, ort } from './daten';
import { lagerBelegt } from './handel';
import { beherrschteLaender, type Meldung, type Spielstand } from './regeln';

export interface Aufgabe { id: string; art: string; wert: number; lohn: number; ort?: string; orte?: string[] }
export const AUFGABEN: Aufgabe[] = sagaDaten.aufgaben;
export const OFFEN_ZUGLEICH = sagaDaten.offenZugleich;

/** Was für die Saga mitgezählt wird */
export interface SagaStand { erledigt: string[]; siege: number; klostersiege: number; kundschaft: number; handel: number; handelErloes: number; siegeIn: string[] }

export function leereSaga(): SagaStand {
  return { erledigt: [], siege: 0, klostersiege: 0, kundschaft: 0, handel: 0, handelErloes: 0, siegeIn: [] };
}

/** Zählt neue Meldungen mit. */
export function sagaZaehlen(d: Daten, sg: SagaStand, m: Meldung): void {
  if (m.art === 'sieg') {
    sg.siege++;
    if (ort(d, m.ziel).kampf === 'kloster') sg.klostersiege++;
    if (!sg.siegeIn.includes(m.ziel)) sg.siegeIn.push(m.ziel);
  } else if (m.art === 'kundschaft') sg.kundschaft++;
  else if (m.art === 'handel' && m.erloes > 0) { sg.handel++; sg.handelErloes += m.erloes; }
}

/** Wie weit ist eine Aufgabe? */
export function fortschritt(st: Spielstand, a: Aufgabe): number {
  const sg = st.saga!;
  switch (a.art) {
    case 'siege': return sg.siege;
    case 'klostersieg': return sg.klostersiege;
    case 'kundschaft': return sg.kundschaft;
    case 'handel': return sg.handel;
    case 'handelErloes': return sg.handelErloes;
    case 'schiffe': return st.schiffe.filter((s) => s.zustand !== 'imBau').length;
    case 'siedlungen': return Object.keys(st.siedlungen).length;
    case 'siedlungOrt': return st.siedlungen[a.ort!] ? 1 : 0;
    case 'bevoelkerung': return Math.floor(st.leute + st.krieger + st.schiffe.reduce((n, s) => n + s.mannschaft, 0) + Object.values(st.besitz).reduce((n, b) => n + b.garnison, 0));
    case 'flotte': return Math.max(0, ...st.schiffe.map((s) => (s.verband ? s.verband.length + 1 : 0)));
    case 'besitz': return Object.keys(st.besitz).length;
    case 'laender': return beherrschteLaender(st).length;
    case 'lager': return lagerBelegt(st.lager);
    case 'siegIn': return sg.siegeIn.some((id) => a.orte!.includes(id)) ? 1 : 0;
    case 'ruhm': return Math.floor(st.ruhm);
    case 'silber': return Math.floor(st.silber);
    default: return 0;
  }
}

/** Die Taten, die gerade offen sind (die nächsten in der Reihe). */
export function offeneAufgaben(st: Spielstand): Aufgabe[] {
  return AUFGABEN.filter((a) => !st.saga!.erledigt.includes(a.id)).slice(0, OFFEN_ZUGLEICH);
}

/** Prüft die offenen Taten und zahlt den Lohn aus. */
export function sagaPruefen(st: Spielstand, zeit: number): Meldung[] {
  const neu: Meldung[] = [];
  for (let weiter = true; weiter;) {
    weiter = false;
    for (const a of offeneAufgaben(st)) {
      if (fortschritt(st, a) < a.wert) continue;
      st.saga!.erledigt.push(a.id);
      st.silber += a.lohn;
      neu.push({ zeit, art: 'saga', aufgabe: a.id, silber: a.lohn });
      weiter = true;
    }
  }
  return neu;
}
