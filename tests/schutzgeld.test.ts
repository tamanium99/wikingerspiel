import { describe, expect, it } from 'vitest';
import { DATEN as D, ort } from '../src/core/daten';
import { absichtenFuer, fahrtDauer, losfahren, type Meldung, neuesSpiel, type Spielstand, vorspulen } from '../src/core/regeln';
import { SCHUTZGELD, tributAktiv, WINTERLAGER, winterlager, winterlagerSetzen } from '../src/core/schutzgeld';

const START = Date.UTC(2026, 11, 16, 8, 0);
const MIN = 60_000, STD = 60 * MIN, TAG = 24 * STD;
const kopie = (s: Spielstand): Spielstand => JSON.parse(JSON.stringify(s));
const finde = (st: Spielstand, art: Meldung['art']) => st.meldungen.filter((m) => m.art === art);

function beruehmt(seed = 7): Spielstand {
  const st = neuesSpiel(D, START, seed);
  st.ruhm = SCHUTZGELD.ruhmMindestens + 10;
  st.krieger = 40;
  return st;
}

describe('Schutzgeld', () => {
  it('gibt es erst nach einem Sieg dort oder mit genug Ruhm', () => {
    const st = neuesSpiel(D, START, 1);
    expect(absichtenFuer(D, 'reric', st)).not.toContain('schutzgeld');
    st.saga!.siegeIn.push('reric');
    expect(absichtenFuer(D, 'reric', st)).toContain('schutzgeld');
    expect(absichtenFuer(D, 'paris', st)).not.toContain('schutzgeld');
    st.ruhm = SCHUTZGELD.ruhmMindestens;
    expect(absichtenFuer(D, 'paris', st)).toContain('schutzgeld');
  });

  it('ein schwacher Ort zahlt vor vielen Männern: Silber ohne Verluste, dann Tribut', () => {
    const st = beruehmt();
    expect(losfahren(D, st, 1, 'reric', 'schutzgeld', 40)).toBeNull();
    vorspulen(D, st, START + 10 * MIN);
    const m = finde(st, 'schutzgeld')[0] as Extract<Meldung, { art: 'schutzgeld' }>;
    expect(m).toBeTruthy();
    expect(m.silber).toBe(Math.floor(ort(D, 'reric').beute!.silber * SCHUTZGELD.zahlungAnteil));
    expect(finde(st, 'heimkehr')[0]).toMatchObject({ mannschaft: 40, ladung: { silber: m.silber } });
    expect(tributAktiv(st, 'reric')).toBeTruthy();
    expect(st.ziele.reric.wachsamkeit).toBeLessThan(D.regeln.pluendern.wachsamkeitProUeberfall);
    expect(st.ziele.reric.handelsSperreBis).toBe(0);
    // Während Tribut läuft, fordert man nicht noch einmal
    expect(absichtenFuer(D, 'reric', st)).not.toContain('schutzgeld');
  });

  it('eine starke Stadt weigert sich vor wenigen Männern, das Schiff kehrt leer heim', () => {
    const st = beruehmt();
    expect(losfahren(D, st, 1, 'paris', 'schutzgeld', 5)).toBeNull();
    vorspulen(D, st, START + 4 * TAG);
    expect(finde(st, 'schutzgeldAbgelehnt')).toHaveLength(1);
    expect(finde(st, 'heimkehr')[0]).toMatchObject({ mannschaft: 5, ladung: { silber: 0 } });
    expect(st.tribut?.paris).toBeUndefined();
    expect(st.ziele.paris.wissen).not.toBeNull();
  });

  it('der Tribut bringt genau Tage × Satz und endet mit einer Meldung', () => {
    const st = beruehmt();
    losfahren(D, st, 1, 'reric', 'schutzgeld', 40);
    vorspulen(D, st, START + 10 * MIN);
    const ohne = kopie(st);
    const rest = st.tribut!.reric.proStunde * (st.tribut!.reric.bis - st.jetzt) / STD;
    expect(rest).toBeCloseTo(ort(D, 'reric').beute!.silber * SCHUTZGELD.tributAnteilProTag * SCHUTZGELD.tributTage, 0);
    delete ohne.tribut;
    vorspulen(D, st, START + 7 * TAG);
    vorspulen(D, ohne, START + 7 * TAG);
    expect(st.silber - ohne.silber).toBeCloseTo(rest, 3);
    expect(finde(st, 'tributEnde')).toHaveLength(1);
    expect(st.tribut?.reric).toBeUndefined();
  });

  it('ein Überfall beendet den Tribut', () => {
    const st = beruehmt();
    losfahren(D, st, 1, 'reric', 'schutzgeld', 40);
    vorspulen(D, st, START + 2 * STD);
    expect(st.schiffe[0].zustand).toBe('daheim');
    losfahren(D, st, 1, 'reric', 'ueberfall', 40);
    vorspulen(D, st, START + 2 * TAG);
    expect(finde(st, 'tributEnde')[0]).toMatchObject({ gebrochen: true });
    expect(tributAktiv(st, 'reric')).toBeNull();
  });

  it('ein großer Sprung ergibt dasselbe wie viele kleine Schritte', () => {
    const a = beruehmt(99);
    losfahren(D, a, 1, 'reric', 'schutzgeld', 40);
    const b = kopie(a);
    vorspulen(D, a, START + 8 * TAG);
    for (let t = START; t <= START + 8 * TAG; t += 11 * MIN + 7_000) vorspulen(D, b, t);
    vorspulen(D, b, START + 8 * TAG);
    for (const k of ['nahrung', 'eisen', 'silber', 'ruhm'] as const) expect(b[k]).toBeCloseTo(a[k], 3);
    // (Die Aufteilung Leute/Krieger an der Höchstgrenze weicht schon ohne Schutzgeld minimal ab)
    expect(b.leute + b.krieger).toBeCloseTo(a.leute + a.krieger, 3);
    expect(b.meldungen.filter((m) => m.art !== 'saga')).toEqual(a.meldungen.filter((m) => m.art !== 'saga'));
  });
});

describe('Winterlager', () => {
  it('nur in eigenem Ort oder großer Siedlung; Fahrten in der Nähe sind kürzer', () => {
    const st = neuesSpiel(D, START, 3);
    st.fahrten = 1;
    const london = fahrtDauer(D, st, 'london');
    const kiew = fahrtDauer(D, st, 'kiew');
    expect(winterlagerSetzen(D, st, 'sheppey')).toBe('fehler.keinWinterlager');
    st.besitz.sheppey = { garnison: 10, schwerpunkt: 'landwirtschaft', plan: 'halten', verlustgrenze: 0.5, naechsterAngriff: START + 30 * TAG };
    expect(winterlagerSetzen(D, st, 'sheppey')).toBeNull();
    expect(fahrtDauer(D, st, 'london')).toBeCloseTo(london * WINTERLAGER.dauerFaktor, -1);
    expect(fahrtDauer(D, st, 'kiew')).toBe(kiew);
    // Geht der Ort verloren, gilt das Lager nicht mehr
    delete st.besitz.sheppey;
    expect(winterlager(D, st)).toBeNull();
    expect(fahrtDauer(D, st, 'london')).toBe(london);
    st.siedlungen.dublin = { leute: WINTERLAGER.siedlungMindestLeute - 1 };
    expect(winterlagerSetzen(D, st, 'dublin')).toBe('fehler.keinWinterlager');
    st.siedlungen.dublin.leute = WINTERLAGER.siedlungMindestLeute;
    expect(winterlagerSetzen(D, st, 'dublin')).toBeNull();
    expect(fahrtDauer(D, st, 'armagh')).toBeLessThan(fahrtDauer(D, { ...st, winterlager: null }, 'armagh'));
  });

  it('die Dauer steht bei der Abfahrt fest, späteres Aufgeben ändert die Fahrt nicht', () => {
    const st = neuesSpiel(D, START, 3);
    st.fahrten = 1;
    st.besitz.sheppey = { garnison: 10, schwerpunkt: 'landwirtschaft', plan: 'halten', verlustgrenze: 0.5, naechsterAngriff: START + 30 * TAG };
    winterlagerSetzen(D, st, 'sheppey');
    const dauer = fahrtDauer(D, st, 'london');
    losfahren(D, st, 1, 'london', 'kundschaft', 5);
    winterlagerSetzen(D, st, null);
    expect(st.schiffe[0].auftrag!.dauer).toBe(dauer);
  });
});
