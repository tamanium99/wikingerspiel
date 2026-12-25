import { describe, expect, it, vi } from 'vitest';

// Saga-Lohn wird beim Nachsehen ausgezahlt, das verschiebt Silber je nach Rechenweise. Für diese Prüfungen aus.
const aus = vi.hoisted(() => new Set<string>(['saga']));
vi.mock('../src/core/schalter', () => ({ an: (name: string) => !aus.has(name) }));

import { DATEN as D } from '../src/core/daten';
import { EREIGNISSE, EREIGNIS_WERTE, entscheiden, ereignisAusloesen, offeneEntscheidung } from '../src/core/ereignisse';
import { ergaenzen, losfahren, neuesSpiel, type Spielstand, vorspulen } from '../src/core/regeln';
import de from '../src/i18n/de.json';

const START = Date.UTC(2026, 11, 16, 8, 0);
const MIN = 60_000, STD = 60 * MIN, TAG = 24 * STD;
const kopie = (s: Spielstand): Spielstand => JSON.parse(JSON.stringify(s));
const ereignisMeldungen = (st: Spielstand) => st.meldungen.filter((m) => m.art === 'ereignis');

/** Ein Spiel, in dem das erste Schiff schon einmal heimgekehrt ist. */
function nachErsterFahrt(seed = 7): Spielstand {
  const st = neuesSpiel(D, START, seed);
  expect(losfahren(D, st, 1, D.volk.ersteFahrt, 'ueberfall', 30)).toBeNull();
  vorspulen(D, st, START + 15 * MIN);
  expect(st.meldungen.some((m) => m.art === 'heimkehr')).toBe(true);
  return st;
}

describe('Ereignisse', () => {
  it('vor der ersten Heimkehr gibt es keine Ereignisse', () => {
    const st = neuesSpiel(D, START, 3);
    vorspulen(D, st, START + 5 * TAG);
    expect(ereignisMeldungen(st)).toHaveLength(0);
    expect(st.ereignisse!.naechstes).toBe(0);
  });

  it('nach der ersten Heimkehr kommen Ereignisse etwa alle 1 bis 2 Tage', () => {
    const st = nachErsterFahrt();
    vorspulen(D, st, START + 10 * TAG);
    const m = ereignisMeldungen(st);
    // Entscheidungen warten bis zu einem Tag, also etwa alle 2 bis 3 Tage ein neues
    const angefangen = m.filter((x) => x.art === 'ereignis' && (x.neu || !x.wahl));
    expect(angefangen.length).toBeGreaterThanOrEqual(3);
    expect(angefangen.length).toBeLessThanOrEqual(10);
    expect(angefangen[0].zeit).toBeLessThanOrEqual(START + 15 * MIN + EREIGNIS_WERTE.ersteNachStunden * STD);
  });

  it('ein großer Sprung ergibt dasselbe wie viele kleine Schritte', () => {
    for (const seed of [1, 7, 99]) {
      const a = nachErsterFahrt(seed);
      const b = kopie(a);
      const bis = START + 8 * TAG;
      vorspulen(D, a, bis);
      for (let t = b.jetzt; t <= bis; t += 11 * MIN + 7_000) vorspulen(D, b, t);
      vorspulen(D, b, bis);
      for (const k of ['leute', 'krieger', 'nahrung', 'eisen', 'silber', 'ruhm'] as const) expect(b[k]).toBeCloseTo(a[k], 3);
      expect(b.ereignisse).toEqual(a.ereignisse);
      expect(ereignisMeldungen(b)).toEqual(ereignisMeldungen(a));
      expect(b.wuerfe).toBe(a.wuerfe);
    }
  });

  it('ohne Antwort nimmt das Spiel nach der Frist die vorsichtige Möglichkeit', () => {
    const st = nachErsterFahrt();
    ereignisAusloesen(D, st, 'opferfest');
    const offen = offeneEntscheidung(st)!;
    expect(offen.ereignis).toBe('opferfest');
    const nahrung = st.nahrung;
    vorspulen(D, st, offen.frist - MIN);
    expect(offeneEntscheidung(st)).not.toBeNull();
    vorspulen(D, st, offen.frist + MIN);
    const m = ereignisMeldungen(st).find((x) => x.art === 'ereignis' && x.wahl);
    expect(m).toMatchObject({ ereignis: 'opferfest', wahl: 'keins', auto: true, zeit: offen.frist });
    expect(st.nahrung).toBeGreaterThan(nahrung - 1); // kein Fest, also nichts verfüttert
    expect(st.ereignisse!.naechstes).toBeGreaterThanOrEqual(offen.frist + EREIGNIS_WERTE.abstandStundenMin * STD);
  });

  it('Kosten werden bezahlt und Folgen greifen', () => {
    const st = nachErsterFahrt();
    st.silber = 1000;
    ereignisAusloesen(D, st, 'skalde');
    const offen = offeneEntscheidung(st)!;
    const kosten = offen.wahl.find((w) => w.id === 'bezahlen')!.kosten.silber!;
    const ruhm = st.ruhm, silber = st.silber;
    const r = entscheiden(D, st, 'bezahlen');
    expect(typeof r).not.toBe('string');
    expect(st.silber).toBeCloseTo(silber - kosten, 5);
    expect(st.ruhm).toBeCloseTo(ruhm + 8, 5);
    expect(offeneEntscheidung(st)).toBeNull();
    expect(entscheiden(D, st, 'bezahlen')).toBe('fehler.keineEntscheidung');
  });

  it('zu teure Möglichkeiten gehen nicht', () => {
    const st = nachErsterFahrt();
    ereignisAusloesen(D, st, 'skalde');
    st.silber = 0;
    expect(entscheiden(D, st, 'bezahlen')).toBe('fehler.zuWenigSilber');
    expect(typeof entscheiden(D, st, 'fortschicken')).toBe('object');
  });

  it('Frieden mit einem Ort verbietet den Überfall', () => {
    const st = nachErsterFahrt();
    st.saga!.siege = 5;
    ereignisAusloesen(D, st, 'koenigsbote');
    const offen = offeneEntscheidung(st)!;
    expect(offen.ziel).toBeTruthy();
    const silber = st.silber;
    entscheiden(D, st, 'annehmen');
    expect(st.silber).toBeGreaterThan(silber);
    st.krieger = 60;
    expect(losfahren(D, st, 1, offen.ziel!, 'ueberfall', 30)).toBe('fehler.frieden');
    vorspulen(D, st, st.jetzt + 7 * TAG);
    if (!offeneEntscheidung(st) && st.schiffe[0].zustand === 'daheim') expect(losfahren(D, st, 1, offen.ziel!, 'ueberfall', 20)).not.toBe('fehler.frieden');
  });

  it('ein Sturm hält Schiffe auf See auf', () => {
    const st = nachErsterFahrt();
    expect(losfahren(D, st, 1, 'lindisfarne', 'kundschaft', 5)).toBeNull();
    const ankunft = st.schiffe[0].auftrag!.ankunft;
    ereignisAusloesen(D, st, 'sturm');
    entscheiden(D, st, 'schutz');
    expect(st.schiffe[0].auftrag!.ankunft).toBe(ankunft + 8 * STD);
  });

  it('der Gefangene verrät ein Ziel: Verteidigung bekannt oder das Ziel ist gewarnt', () => {
    const st = nachErsterFahrt();
    ereignisAusloesen(D, st, 'gefangener');
    const ziel = offeneEntscheidung(st)!.ziel!;
    const m = entscheiden(D, st, 'glauben');
    if (typeof m === 'string') throw new Error(m);
    if (m.ausgang === 'gut') expect(st.ziele[ziel].wissen).not.toBeNull();
    else expect(st.ziele[ziel].wachsamkeit).toBeGreaterThan(0.9);
  });

  it('Ereignisse, die sofort wirken, bringen etwas', () => {
    const st = nachErsterFahrt();
    st.nahrung = 100;
    ereignisAusloesen(D, st, 'wal');
    expect(st.nahrung).toBeGreaterThan(250);
    expect(offeneEntscheidung(st)).toBeNull();
  });

  it('alte Spielstände ohne Ereignisse laufen weiter', () => {
    const st = nachErsterFahrt();
    delete st.ereignisse;
    ergaenzen(D, st);
    expect(st.ereignisse!.naechstes).toBeGreaterThan(st.jetzt);
    vorspulen(D, st, st.jetzt + 3 * TAG);
    expect(ereignisMeldungen(st).length).toBeGreaterThan(0);
  });

  it('mit dem Schalter aus gibt es keine Ereignisse', () => {
    aus.add('ereignisse');
    try {
      const st = nachErsterFahrt();
      vorspulen(D, st, START + 6 * TAG);
      expect(ereignisMeldungen(st)).toHaveLength(0);
    } finally { aus.delete('ereignisse'); }
  });

  it('jedes Ereignis hat seine Texte und eine erlaubte Standard-Möglichkeit ohne Kosten', () => {
    const texte = de as Record<string, string>;
    expect(EREIGNISSE.length).toBeGreaterThanOrEqual(14);
    for (const ea of EREIGNISSE) {
      expect(texte[`ereignis.${ea.id}.titel`], ea.id).toBeTruthy();
      expect(texte[`ereignis.${ea.id}.text`], ea.id).toBeTruthy();
      if (ea.sofort) continue;
      const std = ea.wahl!.find((w) => w.id === ea.standard);
      expect(std, ea.id).toBeTruthy();
      expect(Object.keys(std!.kosten ?? {}), ea.id).toHaveLength(0);
      for (const w of ea.wahl!) {
        expect(texte[`ereignis.${ea.id}.${w.id}`], `${ea.id}.${w.id}`).toBeTruthy();
        if (w.wurf) for (const a of ['gut', 'schlecht']) expect(texte[`ereignis.${ea.id}.${w.id}.${a}`], `${ea.id}.${w.id}.${a}`).toBeTruthy();
      }
    }
  });

  it('jede Möglichkeit jedes Ereignisses lässt sich ausführen', () => {
    for (const ea of EREIGNISSE) {
      for (const w of ea.wahl ?? [{ id: '' }]) {
        const st = nachErsterFahrt();
        st.silber = 5000; st.nahrung = 1000; st.eisen = 500; st.krieger = 80; st.ruhm = 50; st.saga!.siege = 5; st.saga!.klostersiege = 2;
        ereignisAusloesen(D, st, ea.id);
        if (!w.id) continue;
        const r = entscheiden(D, st, w.id);
        expect(typeof r, `${ea.id}.${w.id}: ${String(r)}`).toBe('object');
        for (const k of ['leute', 'krieger', 'nahrung', 'eisen', 'silber', 'ruhm'] as const) expect(st[k], `${ea.id}.${w.id} ${k}`).toBeGreaterThanOrEqual(0);
      }
    }
  });
});
