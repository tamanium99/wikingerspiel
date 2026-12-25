// Erste Beute, wachsende Halle und das große Ziel (König über das Meer)
import { describe, expect, it, vi } from 'vitest';
const aus = new Set<string>(['ereignisse']);
vi.mock('../src/core/schalter', async (echt) => {
  const s = await echt<typeof import('../src/core/schalter')>();
  return { ...s, an: (n: string) => !aus.has(n) && s.an(n) };
});
import { DATEN as D, datenFuer } from '../src/core/daten';
import { bevoelkerung, ergaenzen, hoechstensLeute, losfahren, type Meldung, neuesSpiel, type Spielstand, vorspulen } from '../src/core/regeln';
import { TITEL, ZIEL_RANG, titelPruefen, zielFortschritt } from '../src/core/titel';
import { LAENDER } from '../src/core/regeln';

const START = Date.UTC(2026, 11, 26, 8, 0);
const MIN = 60_000, STD = 60 * MIN, TAG = 24 * STD;

function ersterSieg(st: Spielstand, d = D): Extract<Meldung, { art: 'sieg' }> {
  expect(losfahren(d, st, 1, d.volk.ersteFahrt, 'ueberfall', 28)).toBeNull();
  const neu = vorspulen(d, st, START + 10 * MIN);
  return neu.find((m) => m.art === 'sieg') as Extract<Meldung, { art: 'sieg' }>;
}

describe('Erste Beute', () => {
  it('der allererste Sieg bringt einen Schatz, sodass etwa 200 Silber zusammenkommen', () => {
    for (const v of ['daenen', 'norweger', 'schweden']) {
      const d = datenFuer(v);
      const st = neuesSpiel(d, START, 3);
      const m = ersterSieg(st, d);
      expect(m.beute.silber).toBeGreaterThanOrEqual(150);
      expect(m.beute.silber).toBeLessThanOrEqual(250);
      expect(st.ersteBeute).toBe(true);
    }
  });

  it('nur beim ersten Sieg, und nicht ohne Schalter', () => {
    const st = neuesSpiel(D, START, 3);
    expect(ersterSieg(st).schatz).toBeGreaterThan(0);
    expect(losfahren(D, st, 1, 'truso', 'ueberfall', Math.floor(st.krieger))).toBeNull();
    const neu = vorspulen(D, st, START + 2 * TAG);
    const sieg = neu.find((m) => m.art === 'sieg') as Extract<Meldung, { art: 'sieg' }> | undefined;
    expect(sieg).toBeDefined();
    expect(sieg!.schatz).toBeUndefined();
    aus.add('ersteBeute');
    try {
      const st2 = neuesSpiel(D, START, 3);
      const m = ersterSieg(st2);
      expect(m.schatz).toBeUndefined();
      expect(m.beute.silber).toBeLessThan(100);
    } finally { aus.delete('ersteBeute'); }
  });

  it('alte Spielstände mit Siegen bekommen keinen Schatz mehr', () => {
    const st = neuesSpiel(D, START, 3);
    delete st.ersteBeute;
    st.saga!.siege = 4;
    ergaenzen(D, st);
    expect(st.ersteBeute).toBe(true);
  });
});

describe('Wachsende Halle', () => {
  it('die Grenze wächst mit Titeln und eigenen Orten', () => {
    const st = neuesSpiel(D, START, 1);
    const grund = D.regeln.wirtschaft.hoechstensLeute, h = D.regeln.halle;
    expect(hoechstensLeute(D, st)).toBe(grund);
    st.titel = 2;
    st.siedlungen.faeroeer = { leute: 20 };
    expect(hoechstensLeute(D, st)).toBe(grund + 2 * h.proTitel + h.proOrt);
    aus.add('wachsendeHalle');
    try { expect(hoechstensLeute(D, st)).toBe(grund); } finally { aus.delete('wachsendeHalle'); }
  });

  it('die Leute wachsen über 400 hinaus, wenn die Halle größer ist', () => {
    const st = neuesSpiel(D, START, 1);
    st.titel = 2;
    st.leute = 395; st.nahrung = 2000;
    vorspulen(D, st, START + 2 * TAG);
    expect(bevoelkerung(st)).toBeGreaterThan(D.regeln.wirtschaft.hoechstensLeute + 10);
    expect(bevoelkerung(st)).toBeLessThanOrEqual(hoechstensLeute(D, st) + 1e-6);
  });
});

describe('Das große Ziel', () => {
  it('ist ein Titel aus titel.json', () => {
    expect(ZIEL_RANG).toBeGreaterThan(0);
    expect(TITEL[ZIEL_RANG].id).toBe('meerkoenig');
  });

  it('wer König über das Meer wird, hat gewonnen; danach geht es weiter', () => {
    const st = neuesSpiel(D, START, 1);
    const ziel = TITEL[ZIEL_RANG];
    st.jetzt = START + 20 * TAG;
    st.ruhm = ziel.ruhm + 5;
    st.leute = ziel.volk;
    // Länder beherrschen: alle Orte der ersten Länder halten
    const besitz = LAENDER.slice(0, ziel.laender).flatMap((l) => l.orte);
    for (const id of besitz) st.besitz[id] = { garnison: 0, schwerpunkt: 'handel', plan: 'halten', verlustgrenze: 0.5, naechsterAngriff: Infinity };
    for (const id of ['hamburg', 'truso', 'gotland', 'grobina', 'ribe', 'wolin', 'utrecht', 'jarrow'].slice(0, Math.max(0, ziel.besitz - besitz.length))) {
      st.besitz[id] = { garnison: 0, schwerpunkt: 'handel', plan: 'halten', verlustgrenze: 0.5, naechsterAngriff: Infinity };
    }
    expect(zielFortschritt(st).filter((z) => z.ist < z.soll)).toEqual([]);
    const neu: Meldung[] = [];
    titelPruefen(st, neu);
    expect(st.titel).toBeGreaterThanOrEqual(ZIEL_RANG);
    expect(neu.filter((m) => m.art === 'reichsieg')).toHaveLength(1);
    expect(st.reichsieg!.dauer).toBe(20 * TAG);
    expect(st.reichsieg!.laender.length).toBeGreaterThanOrEqual(ziel.laender);
    // Nur einmal
    const neu2: Meldung[] = [];
    titelPruefen(st, neu2);
    expect(neu2.some((m) => m.art === 'reichsieg')).toBe(false);
  });

  it('der Fortschritt zeigt je Bedingung Ist und Soll', () => {
    const st = neuesSpiel(D, START, 1);
    const f = zielFortschritt(st);
    expect(f.map((z) => z.art)).toEqual(['ruhm', 'volk', 'besitz', 'laender']);
    expect(f.every((z) => z.ist < z.soll)).toBe(true);
  });
});
