import { describe, expect, it } from 'vitest';
import { DATEN as D } from '../src/core/daten';
import {
  aktuelleBeute, fahrtDauer, kriegerAusruesten, losfahren, neuesSpiel, schaetzung, schiffBauen,
  type Spielstand, verteidigung, vorspulen,
} from '../src/core/regeln';

const START = Date.UTC(2026, 11, 16, 8, 0);
const MIN = 60_000, STD = 60 * MIN, TAG = 24 * STD;
const kopie = (s: Spielstand): Spielstand => JSON.parse(JSON.stringify(s));

describe('Zeit und Fahrten', () => {
  it('die allererste Fahrt nach Reric dauert höchstens 5 Minuten, die zweite normal', () => {
    const st = neuesSpiel(D, START, 1);
    expect(fahrtDauer(D, st, 'reric')).toBeLessThanOrEqual(5 * MIN);
    expect(losfahren(D, st, 1, 'reric', 30)).toBeNull();
    vorspulen(D, st, START + 10 * MIN);
    expect(st.schiffe[0].zustand).toBe('daheim');
    expect(st.silber).toBeGreaterThan(D.volk.start.silber);
    expect(fahrtDauer(D, st, 'reric')).toBeGreaterThan(30 * MIN);
  });

  it('eine Fahrt nach Lindisfarne dauert etwa 4 Stunden', () => {
    const st = neuesSpiel(D, START, 1);
    const h = fahrtDauer(D, st, 'lindisfarne') / STD;
    expect(h).toBeGreaterThan(3.5);
    expect(h).toBeLessThan(5);
  });
});

describe('Nachrechnen der Abwesenheit', () => {
  it('ein großer Sprung ergibt dasselbe wie viele kleine Schritte', () => {
    const a = neuesSpiel(D, START, 42);
    losfahren(D, a, 1, 'lindisfarne', 30);
    const b = kopie(a);
    vorspulen(D, a, START + 3 * TAG);
    for (let t = START; t <= START + 3 * TAG; t += 7 * MIN + 13_000) vorspulen(D, b, t);
    vorspulen(D, b, START + 3 * TAG);
    for (const k of ['leute', 'krieger', 'nahrung', 'eisen', 'silber'] as const) expect(b[k]).toBeCloseTo(a[k], 3);
    expect(b.meldungen).toEqual(a.meldungen);
    expect(b.schiffe).toEqual(a.schiffe);
  });

  it('Fahrt losschicken, Stunden später öffnen: Schiff ist mit Beute zurück', () => {
    const st = neuesSpiel(D, START, 7);
    losfahren(D, st, 1, 'reric', 30);
    vorspulen(D, st, START + 10 * MIN);
    expect(losfahren(D, st, 1, 'jarrow', 25)).toBeNull();
    const silberVorher = st.silber;
    const neu = vorspulen(D, st, START + 12 * STD);
    expect(neu.map((m) => m.art)).toEqual(['sieg', 'heimkehr']);
    expect(st.schiffe[0].zustand).toBe('daheim');
    expect(st.silber).toBeGreaterThan(silberVorher + 100);
  });
});

describe('Plündern', () => {
  it('ein geplündertes Ziel ist leer und erholt sich in etwa 10 Tagen', () => {
    const st = neuesSpiel(D, START, 3);
    losfahren(D, st, 1, 'reric', 30);
    vorspulen(D, st, START + 6 * MIN);
    expect(aktuelleBeute(D, st, 'reric')).toBeLessThan(0.05);
    expect(aktuelleBeute(D, st, 'reric', st.jetzt + 5 * TAG)).toBeCloseTo(0.5, 1);
    expect(aktuelleBeute(D, st, 'reric', st.jetzt + 10 * TAG)).toBe(1);
  });

  it('jeder Überfall macht wachsamer, das fällt langsam wieder ab', () => {
    const st = neuesSpiel(D, START, 3);
    const vorher = verteidigung(D, st, 'reric');
    losfahren(D, st, 1, 'reric', 30);
    vorspulen(D, st, START + 6 * MIN);
    expect(verteidigung(D, st, 'reric')).toBeGreaterThan(vorher);
    expect(verteidigung(D, st, 'reric', st.jetzt + 30 * TAG)).toBeCloseTo(vorher, 5);
  });

  it('Dorestad ist vor dem ersten Besuch unbekannt', () => {
    const st = neuesSpiel(D, START, 3);
    expect(schaetzung(D, st, 'dorestad')).toBe('unbekannt');
    expect(schaetzung(D, st, 'reric')).toBe('schwach');
  });

  it('weit unterlegen: alle Männer und das Schiff sind verloren, Lejre bleibt', () => {
    const st = neuesSpiel(D, START, 5);
    losfahren(D, st, 1, 'dorestad', 10);
    vorspulen(D, st, START + TAG);
    expect(st.schiffe.length).toBe(0);
    expect(st.meldungen.some((m) => m.art === 'totalverlust')).toBe(true);
    expect(st.krieger).toBe(20);
  });

  it('knapp verloren: ein Teil kommt ohne Beute heim', () => {
    const st = neuesSpiel(D, START, 5);
    st.ziele.hamburg.wachsamkeit = 0.25; // Abwehr 30
    losfahren(D, st, 1, 'hamburg', 25);
    vorspulen(D, st, START + 2 * TAG);
    const knapp = st.meldungen.find((m) => m.art === 'knapp');
    expect(knapp).toBeDefined();
    expect(st.schiffe[0].zustand).toBe('daheim');
    expect(st.krieger).toBeGreaterThan(5);
    expect(st.krieger).toBeLessThan(30);
  });
});

describe('Handel und Schiffbau', () => {
  it('in Haithabu wird Silber gegen Eisen getauscht', () => {
    const st = neuesSpiel(D, START, 1);
    st.fahrten = 1;
    const eisen = st.eisen;
    expect(losfahren(D, st, 1, 'haithabu', 10, 90)).toBeNull();
    expect(st.silber).toBe(30);
    vorspulen(D, st, START + 5 * STD);
    expect(st.eisen - eisen).toBeGreaterThanOrEqual(30);
  });

  it('das zweite Schiff kostet 300 Silber, 50 Eisen, 30 Leute und braucht 6 Stunden', () => {
    const st = neuesSpiel(D, START, 1);
    st.silber = 400; st.eisen = 60;
    expect(schiffBauen(D, st)).toBeNull();
    expect(st.silber).toBe(100);
    expect(st.leute).toBe(10);
    vorspulen(D, st, START + 5 * STD);
    expect(st.schiffe[1].zustand).toBe('imBau');
    vorspulen(D, st, START + 6 * STD);
    expect(st.schiffe[1].zustand).toBe('daheim');
    expect(st.krieger).toBe(60);
    expect(schiffBauen(D, st)).toBe('fehler.genugSchiffe');
  });

  it('Krieger ausrüsten kostet Eisen', () => {
    const st = neuesSpiel(D, START, 1);
    expect(kriegerAusruesten(D, st, 5)).toBeNull();
    expect(st.eisen).toBe(0);
    expect(kriegerAusruesten(D, st, 1)).toBe('fehler.zuWenigEisen');
  });
});

describe('Wirtschaft', () => {
  it('Leute wachsen von selbst, aber nicht über die Grenze', () => {
    const st = neuesSpiel(D, START, 1);
    vorspulen(D, st, START + 30 * TAG);
    expect(st.leute + st.krieger).toBeLessThanOrEqual(D.regeln.wirtschaft.hoechstensLeute + 1e-9);
    expect(st.leute).toBeGreaterThan(D.volk.start.leute);
    expect(st.nahrung).toBeGreaterThanOrEqual(0);
  });
});
