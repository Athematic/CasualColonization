// Convict transport (docs/design/australia.md A11, Australia step 5; convicts.ts): the Americas'
// New game option and the hidden test scenario `test-convicts` (convicts-scenario.ts).
import { describe, expect, it } from 'vitest';
import {
  AMERICAS,
  applyCommand,
  assignJob,
  buildingCapacityPerWorker,
  cannotPetition,
  colonyReport,
  colonyWorkers,
  convictCrosses,
  convictLiberty,
  convictRules,
  createGame,
  createUnit,
  decodeGameCode,
  encodeGameCode,
  landingColony,
  settingsFromConfig,
  foundColony,
  learnSkill,
  libertyCut,
  newGameOptions,
  player,
  processColony,
  removeUnit,
  sentenceText,
  turnOfYear,
  UNIT_TYPES,
  yearsLeft,
  type GameConfig,
  type GameState,
  type UnitTypeId,
} from '../src/index.js';
import { colonyList, unitList } from '../src/unitindex.js';

const BASE: GameConfig = { seed: 21, mapSize: 'small', nations: ['england', 'france'], humans: [], ai: { england: 'naive', france: 'creative' } };

/** An English unit with its moves. */
function unit(s: GameState, type: UnitTypeId, x: number, y: number) {
  const u = createUnit(s, 'england', type, { kind: 'map', x, y });
  u.moves = 3;
  return u;
}

/** A game at `year` with England's one colony on open plains (and France's units gone), every nation a computer. */
function game(config: Partial<GameConfig>, year = 1720) {
  const s = createGame({ ...BASE, ...config });
  for (const u of unitList(s)) removeUnit(s, u.id);
  for (const st of Object.values(s.settlements)) delete s.settlements[st.id];
  const w = s.map.width;
  const cy = Math.floor(s.map.height / 2);
  const cx = Math.floor(w / 2);
  for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) s.map.tiles[(cy + dy) * w + cx + dx] = { t: 'plains', p: true };
  const founder = unit(s, 'freeColonist', cx, cy);
  foundColony(s, founder.id);
  s.turn = turnOfYear(year);
  const colony = colonyList(s)[0];
  return { s, colony, p: player(s, 'england') };
}

/** Ends turns until the game reaches the first turn of `year`. */
function playTo(s: GameState, year: number) {
  const goal = turnOfYear(year);
  let guard = 2000;
  while (s.turn < goal && guard-- > 0) applyCommand(s, { type: 'endTurn' });
}

const convictsOf = (s: GameState, owner = 'england') => unitList(s).filter((u) => u.owner === owner && u.type === 'convict');

describe('convict transport: the Americas option', () => {
  it('is off by default: no rules, no book, no convicts', () => {
    const { s, p } = game({}, 1716);
    expect(convictRules(s)).toBeUndefined();
    playTo(s, 1730);
    expect(p.convicts).toBeUndefined();
    expect(convictsOf(s)).toHaveLength(0);
    expect(applyCommand(s, { type: 'askConvicts', on: true })).toMatchObject({ ok: false });
  });

  it('is offered on the New game screen of the Americas only', () => {
    expect(newGameOptions(AMERICAS).convicts).toMatchObject({ nations: ['england'], from: 1718, to: 1775 });
  });

  it('lands a convict at England\'s first colony every second year from 1718, free after seven years', () => {
    const { s, colony, p } = game({ convicts: true }, 1716);
    expect(convictRules(s)?.option).toBe(true);
    playTo(s, 1718);
    expect(convictsOf(s)).toHaveLength(0);
    playTo(s, 1719);
    // 1718: half a convict owed; 1719: the first lands.
    expect(p.convicts).toMatchObject({ landed: 1 });
    const [first] = convictsOf(s);
    expect(first.loc).toMatchObject({ x: colony.x, y: colony.y });
    expect(yearsLeft(s, first)).toBe(7);
    expect(sentenceText(s, first)).toBe('Free in 7 years.');
    playTo(s, 1726);
    // Seven years' service and then free, with no ticket of leave in the Americas.
    expect(s.units[first.id]?.type ?? 'gone').not.toBe('ticketOfLeave');
    expect(p.convicts!.freed + (s.units[first.id] ? 0 : 1)).toBeGreaterThanOrEqual(1);
    expect(p.convicts!.landed).toBe(4);
    // France receives none.
    expect(player(s, 'france').convicts).toBeUndefined();
  });

  it('a game code carries the option, and codes without it are as before', () => {
    const on = settingsFromConfig({ ...BASE, convicts: true });
    expect(decodeGameCode(encodeGameCode(on))).toMatchObject({ ok: true, settings: { convicts: true } });
    const off = encodeGameCode(settingsFromConfig(BASE));
    expect(off).toBe(encodeGameCode({ ...settingsFromConfig(BASE) }));
    expect((decodeGameCode(off) as { settings: object }).settings).not.toHaveProperty('convicts');
  });

  it('no petition before the first transport', () => {
    const { s, colony } = game({ convicts: true }, 1710);
    colony.liberty = 200 * colonyWorkers(s, colony).length;
    expect(cannotPetition(s, 'england')).toMatch(/begins in 1718/);
    s.turn = turnOfYear(1718);
    expect(cannotPetition(s, 'england')).toBeNull();
  });

  it('ends with the War of Independence: no transports after a declaration', () => {
    const { s, p } = game({ convicts: true }, 1730);
    p.independence = 'declared';
    playTo(s, 1736);
    expect(p.convicts?.landed ?? 0).toBe(0);
  });
});

describe('convict transport: the rules (test scenario)', () => {
  const at = (year = 1620) => game({ scenario: 'test-convicts' }, year);

  it('lands one convict a year in each nation\'s first colony, two while it asks', () => {
    const { s, p } = at(1620);
    playTo(s, 1623);
    expect(p.convicts!.landed).toBe(3);
    expect(p.convicts!.asked).toBeUndefined();
    // France has no colony: its transports land nowhere.
    expect(player(s, 'france').convicts?.landed ?? 0).toBe(0);
    p.ai = undefined;
    p.human = true;
    s.current = s.players.indexOf(p);
    expect(applyCommand(s, { type: 'askConvicts', on: true })).toMatchObject({ ok: true });
    expect(p.convicts!.asked).toBe(true);
    playTo(s, 1625);
    expect(p.convicts!.landed).toBe(7);
  });

  it('a transport lands at the colony with the most food to spare', () => {
    const { s, colony } = at(1620);
    const second = unit(s, 'freeColonist', colony.x + 3, colony.y);
    foundColony(s, second.id);
    const other = colonyList(s).find((c) => c.id !== colony.id)!;
    other.buildings.docks = 0;
    expect([colony.id, other.id]).toContain(landingColony(s, 'england')!.id);
    for (let i = 0; i < 2; i++) assignJob(s, unit(s, 'freeColonist', colony.x, colony.y).id, colony.id, { kind: 'building', building: 'carpenter' });
    expect(landingColony(s, 'england')!.id).toBe(other.id);
  });

  it('serves four years to a ticket of leave and four more to freedom', () => {
    const { s, colony } = at(1620);
    const u = unit(s, 'convict', colony.x, colony.y);
    u.servedSince = s.turn;
    expect(sentenceText(s, u)).toBe('Ticket of leave in 4 years.');
    playTo(s, 1624);
    expect(s.units[u.id].type).toBe('ticketOfLeave');
    expect(sentenceText(s, s.units[u.id])).toBe('Free in 4 years.');
    playTo(s, 1628);
    expect(s.units[u.id].type).toBe('freeColonist');
    expect(s.units[u.id].servedSince).toBeUndefined();
  });

  it('a convict makes no bells, and convicts at work cut liberty by 5% each, to half', () => {
    const { s, colony } = at();
    expect(buildingCapacityPerWorker(s, colony, 'townHall', 'convict')).toBe(0);
    expect(buildingCapacityPerWorker(s, colony, 'townHall', 'ticketOfLeave')).toBeGreaterThan(0);
    expect(buildingCapacityPerWorker(s, colony, 'carpenter', 'convict')).toBe(buildingCapacityPerWorker(s, colony, 'carpenter', 'pettyCriminal'));
    expect(libertyCut(s, colony)).toBe(0);
    const worker = colonyWorkers(s, colony)[0];
    assignJob(s, worker.id, colony.id, { kind: 'building', building: 'townHall' });
    for (let i = 0; i < 3; i++) {
      const c = unit(s, 'convict', colony.x, colony.y);
      assignJob(s, c.id, colony.id);
    }
    expect(libertyCut(s, colony)).toBeCloseTo(0.15);
    expect(convictLiberty(s, colony, 100)).toBe(85);
    for (let i = 0; i < 12; i++) {
      const c = unit(s, 'convict', colony.x, colony.y);
      assignJob(s, c.id, colony.id);
    }
    expect(libertyCut(s, colony)).toBe(0.5);
    // The colony's Sons of Liberty get the cut bells; the Congress all of them.
    const bells = colonyReport(s, colony).produced.bells;
    const before = { liberty: colony.liberty, bells: player(s, 'england').bells };
    processColony(s, colony);
    expect(colony.liberty - before.liberty).toBe(Math.round(bells * 0.5));
    expect(player(s, 'england').bells - before.bells).toBe(bells);
  });

  it('schooling takes a convict to a ticket of leave and a holder to freedom; natives teach neither', () => {
    const { s, colony } = at();
    colony.buildings.schoolhouse = 1;
    const teacher = unit(s, 'expertFarmer', colony.x, colony.y);
    assignJob(s, teacher.id, colony.id, { kind: 'building', building: 'schoolhouse' });
    const c = unit(s, 'convict', colony.x, colony.y);
    c.servedSince = s.turn - 2;
    assignJob(s, c.id, colony.id);
    for (let i = 0; i < 4; i++) processColony(s, colony);
    expect(s.units[c.id].type).toBe('ticketOfLeave');
    expect(s.units[c.id].servedSince).toBe(s.turn);
    for (let i = 0; i < 4; i++) processColony(s, colony);
    expect(s.units[c.id].type).toBe('freeColonist');
    expect(s.units[c.id].servedSince).toBeUndefined();
    s.settlements.st = { id: 'st', tribe: 'arawak', x: colony.x + 2, y: colony.y, capital: false, skill: 'expertFarmer' } as never;
    const d = unit(s, 'convict', colony.x + 1, colony.y);
    expect(() => learnSkill(s, d.id, 'st')).toThrow(/serving a sentence/);
    expect(UNIT_TYPES.convict.special && UNIT_TYPES.ticketOfLeave.special).toBe(true);
  });

  it('a petition needs 30% liberty; it ends the transports and raises crosses by a quarter', () => {
    const { s, colony, p } = at();
    expect(cannotPetition(s, 'england')).toMatch(/needs 30%/);
    colony.liberty = 200 * colonyWorkers(s, colony).length;
    expect(cannotPetition(s, 'england')).toBeNull();
    p.ai = undefined;
    p.human = true;
    s.current = s.players.indexOf(p);
    expect(convictCrosses(s, p, 100)).toBe(100);
    expect(applyCommand(s, { type: 'petitionConvicts' })).toMatchObject({ ok: true });
    expect(p.convicts!.ended).toBe(s.turn);
    expect(convictCrosses(s, p, 100)).toBe(125);
    const landed = p.convicts!.landed;
    playTo(s, 1626);
    expect(p.convicts!.landed).toBe(landed);
    expect(applyCommand(s, { type: 'petitionConvicts' })).toMatchObject({ ok: false });
    expect(applyCommand(s, { type: 'askConvicts', on: true })).toMatchObject({ ok: false });
  });

  it('computer players: Naive never petitions, Creative petitions as soon as it may', () => {
    const naive = at();
    naive.p.ai = 'naive';
    naive.colony.liberty = 200 * colonyWorkers(naive.s, naive.colony).length;
    playTo(naive.s, 1622);
    expect(naive.p.convicts!.ended).toBeUndefined();
    const creative = at();
    creative.p.ai = 'creative';
    creative.colony.liberty = 200 * colonyWorkers(creative.s, creative.colony).length;
    playTo(creative.s, 1622);
    expect(creative.p.convicts!.ended).toBeDefined();
  });
});

describe('convict transport: whole games (test scenario)', () => {
  it('four computer levels play to 1700 with convicts; most landed before 1660 are free by 1700; a save plays on the same', () => {
    const s = createGame({ seed: 5, mapSize: 'small', nations: ['england', 'france', 'netherlands', 'spain'], humans: [], ai: { england: 'naive', france: 'competent', netherlands: 'combative', spain: 'creative' }, scenario: 'test-convicts', colonyCharter: true });
    playTo(s, 1660);
    const landedBefore = s.players.reduce((n, p) => n + (p.convicts?.landed ?? 0), 0);
    expect(landedBefore).toBeGreaterThan(20);
    const copy = JSON.parse(JSON.stringify(s)) as GameState;
    playTo(s, 1700);
    playTo(copy, 1700);
    expect(JSON.stringify(copy)).toBe(JSON.stringify(s));
    const book = s.players.map((p) => p.convicts).filter((b) => b);
    expect(book.length).toBeGreaterThan(0);
    const freed = book.reduce((n, b) => n + b!.freed, 0);
    expect(freed).toBeGreaterThan(0);
    // Every serving unit has its term's start.
    for (const u of unitList(s)) if (UNIT_TYPES[u.type].sentence) expect(u.servedSince).toBeTypeOf('number');
  }, 120_000);
});
