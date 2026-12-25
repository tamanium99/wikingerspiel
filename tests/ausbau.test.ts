// Prüfungen für die Silber-Neuerungen: Schiffsarten, Wall, Gefolgsleute, Eisen daheim, Garnison-Empfehlung, Ruhm-Grenze.
import { describe, expect, it, vi } from 'vitest';
vi.mock('../src/core/schalter', async (echt) => {
  const s = await echt<typeof import('../src/core/schalter')>();
  return { ...s, an: (n: string) => n !== 'ereignisse' && s.an(n) };
});
import { DATEN as D, datenFuer } from '../src/core/daten';
import {
  bevoelkerung, eisenDaheimPreis, eisenVerkaufen, ergaenzen, haltChance, hoechstensSchiffe, kannSchiffBauen, losfahren, mindestGarnison, nahrungProStunde, neuesSpiel,
  schiffBauen, sichereGarnison, type Spielstand, vorspulen,
} from '../src/core/regeln';
import { artWerte, befestigen, gefolgeAnwerben, gefolgeWartend, mauerFaktor, platzFuerLadung, platzFuerMann } from '../src/core/ausbau';

const START = Date.UTC(2026, 11, 26, 8, 0);
const MIN = 60_000, STD = 60 * MIN, TAG = 24 * STD;
const kopie = (s: Spielstand): Spielstand => JSON.parse(JSON.stringify(s));

describe('Schiffsarten', () => {
  it('Knorr trägt mehr Ladung und Siedler, Drachenschiff mehr Männer', () => {
    const st = neuesSpiel(D, START, 1);
    st.silber = 5000; st.eisen = 500; st.leute = 200;
    expect(schiffBauen(D, st, 'knorr')).toBeNull();
    expect(schiffBauen(D, st, 'drache')).toBeNull();
    vorspulen(D, st, START + 13 * STD);
    const [karve, knorr, drache] = st.schiffe;
    expect(knorr.art).toBe('knorr');
    expect(platzFuerMann(D, st, [drache.id])).toBe(artWerte(D, 'drache').mannschaft);
    expect(platzFuerLadung(D, st, knorr)).toBeGreaterThan(platzFuerLadung(D, st, karve));
    // Drachenschiff und Karve zusammen: Platz für beide Mannschaften
    expect(losfahren(D, st, drache.id, 'lindisfarne', 'ueberfall', 110, 0, 0, { begleiter: [karve.id] })).toBeNull();
    expect(losfahren(D, st, knorr.id, 'faeroeer', 'siedeln', 5, 0, 60)).not.toBe('fehler.zuVieleSiedler');
  });

  it('sind alle Plätze belegt, kann eine Karve gegen ein größeres Schiff getauscht werden', () => {
    const st = neuesSpiel(D, START, 2);
    st.silber = 20000; st.eisen = 1000; st.leute = 300;
    while (st.schiffe.length < hoechstensSchiffe(D, st)) expect(schiffBauen(D, st)).toBeNull();
    vorspulen(D, st, START + 7 * STD);
    expect(kannSchiffBauen(D, st, 'drache')).toBe('fehler.genugSchiffe');
    const alt = st.schiffe[0];
    const silber = st.silber;
    expect(schiffBauen(D, st, 'drache', alt.id)).toBeNull();
    expect(st.schiffe.length).toBe(hoechstensSchiffe(D, st));
    expect(st.schiffe.some((s) => s.id === alt.id)).toBe(false);
    expect(st.silber).toBe(silber - artWerte(D, 'drache').kosten.silber + Math.floor(artWerte(D, 'karve').kosten.silber * D.regeln.schiffsarten.ersetzenErloes));
  });
});

describe('Garnison und Wall', () => {
  it('die empfohlene Garnison hält mit guter Chance, die kleinste nicht', () => {
    const st = neuesSpiel(D, START, 3);
    const min = mindestGarnison(D, 'ribe'), sicher = sichereGarnison(D, st, 'ribe');
    expect(sicher).toBeGreaterThan(min);
    expect(haltChance(D, st, 'ribe', sicher)).toBeGreaterThanOrEqual(D.regeln.staedte.sicherChance);
    expect(haltChance(D, st, 'ribe', min)).toBeLessThan(0.5);
    // Mit Wall reichen weniger Männer
    expect(sichereGarnison(D, st, 'ribe', { wall: true })).toBeLessThan(sicher);
  });

  it('die Chance stimmt mit vielen ausgewürfelten Gegenangriffen überein', () => {
    const d = datenFuer('daenen');
    let gehalten = 0;
    const n = 300;
    const sicher = sichereGarnison(d, neuesSpiel(d, START, 1), 'hamburg');
    for (let seed = 1; seed <= n; seed++) {
      const st = neuesSpiel(d, START, seed);
      st.besitz.hamburg = { garnison: sicher, schwerpunkt: 'landwirtschaft', plan: 'halten', verlustgrenze: 0.5, naechsterAngriff: START + STD };
      st.rivalen = {};
      vorspulen(d, st, START + 2 * STD);
      const m = st.meldungen.find((x) => x.art === 'angriff');
      if (m && m.art === 'angriff' && m.ausgang === 'gehalten') gehalten++;
    }
    expect(gehalten / n).toBeGreaterThan(D.regeln.staedte.sicherChance - 0.07);
  });

  it('Wall: einmal je Ort, wirkt erst nach der Bauzeit', () => {
    const st = neuesSpiel(D, START, 5);
    st.silber = 10000; st.eisen = 500;
    st.besitz.hamburg = { garnison: 20, schwerpunkt: 'landwirtschaft', plan: 'halten', verlustgrenze: 0.5, naechsterAngriff: START + 10 * TAG };
    expect(befestigen(D, st, 'hamburg', 2)).toBeNull();
    expect(befestigen(D, st, 'hamburg', 2)).toBe('fehler.schonBefestigt');
    expect(mauerFaktor(D, st.besitz.hamburg, START + STD)).toBe(D.regeln.staedte.mauerFaktor);
    expect(mauerFaktor(D, st.besitz.hamburg, START + 2 * TAG)).toBe(D.regeln.befestigung.mauerFaktor);
    expect(befestigen(D, st, 'york', 4)).toBe('fehler.keinZiel');
  });
});

describe('Gefolgsleute', () => {
  it('kosten Silber, nur wenige warten, neue kommen langsam nach', () => {
    const st = neuesSpiel(D, START, 6);
    st.silber = 10000;
    const g = D.regeln.gefolge;
    expect(gefolgeWartend(D, st)).toBe(g.hoechstensWartend);
    const krieger = st.krieger;
    expect(gefolgeAnwerben(D, st, g.hoechstensWartend)).toBeNull();
    expect(st.krieger).toBe(krieger + g.hoechstensWartend);
    expect(st.silber).toBe(10000 - g.hoechstensWartend * g.silberProMann);
    expect(gefolgeAnwerben(D, st, 1)).toBe('fehler.gefolgeKeine');
    vorspulen(D, st, START + TAG);
    expect(gefolgeWartend(D, st)).toBe(Math.min(g.hoechstensWartend, g.nachschubProTag));
  });

  it('nicht über die Grenze der Leute', () => {
    const st = neuesSpiel(D, START, 7);
    st.silber = 10000;
    st.leute = D.regeln.wirtschaft.hoechstensLeute - bevoelkerung(st) + st.leute - 2;
    expect(gefolgeAnwerben(D, st, 5)).toBe('fehler.gefolgeKeinPlatz');
    expect(gefolgeAnwerben(D, st, 2)).toBeNull();
  });

  it('alte Spielstände ohne die neuen Felder laufen weiter', () => {
    const st = neuesSpiel(D, START, 8);
    delete st.gefolge;
    for (const s of st.schiffe) delete s.art;
    ergaenzen(D, st);
    expect(gefolgeWartend(D, st)).toBe(D.regeln.gefolge.hoechstensWartend);
    expect(platzFuerMann(D, st, [1])).toBe(D.regeln.schiff.mannschaftHoechstens);
  });
});

describe('Eisen, Nahrung, Ruhm', () => {
  it('Eisen lässt sich daheim verkaufen', () => {
    const st = neuesSpiel(datenFuer('norweger'), START, 9);
    st.eisen = 1000;
    const silber = st.silber;
    expect(eisenVerkaufen(st, 600)).toBeNull();
    expect(st.eisen).toBe(400);
    expect(st.silber).toBe(silber + Math.floor(600 * eisenDaheimPreis()));
    expect(eisenVerkaufen(st, 500)).toBe('fehler.zuWenigEisen');
  });

  it('Nahrung je Stunde wird negativ, wenn fast alle Krieger sind, und der Vorrat bleibt bei 0', () => {
    const st = neuesSpiel(D, START, 10);
    st.krieger += st.leute - 2; st.leute = 2; st.nahrung = 10;
    expect(nahrungProStunde(D, st)).toBeLessThan(0);
    vorspulen(D, st, START + TAG);
    expect(st.nahrung).toBe(0);
  });

  it('Ruhm bringt höchstens so viele Krieger am Tag wie erlaubt, auch in einem Sprung', () => {
    const a = neuesSpiel(D, START, 12);
    a.ruhm = 500; a.nahrung = 2000; a.rivalen = {};
    const b = kopie(a);
    vorspulen(D, a, START + 3 * TAG);
    for (let t = START; t <= START + 3 * TAG; t += 17 * MIN + 7_000) vorspulen(D, b, t);
    vorspulen(D, b, START + 3 * TAG);
    expect(b.krieger).toBeCloseTo(a.krieger, 3);
    expect(a.krieger - 30).toBeLessThanOrEqual(3 * D.regeln.ruhm.zulaufHoechstensProTag + 1e-6);
  });
});
