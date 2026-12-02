/**
 * Convict transport (docs/design/australia.md A11; Australia step 5), a mechanic shared by
 * Australia and the Americas, behind a switch: `mechanics.convicts`. Off in the Americas (where
 * it is a New game option, `GameConfig.convicts`, off by default), the Caribbean and the
 * North-east, where nothing here runs, so those games are unchanged.
 *
 * - **Transports.** While a nation's years of transportation last (`transports`: from, to,
 *   `perYear`), at the start of each year the Crown's transports land its convicts, free of charge,
 *   in the nation's first colony (the oldest it still holds). A nation with no colony receives none
 *   that year. Transportation ends for good with the nation's petition, or when it declares
 *   independence.
 * - **Sentences.** A convict (skill −2: works at a criminal's rate, makes no bells, never becomes an
 *   expert) becomes a ticket-of-leave holder (skill −1, as a servant) after `ticketYears` years in
 *   the colonies, and free after `freeYears` more (`Unit.servedSince`); with `freeYears` 0 a convict
 *   goes straight to freedom (the Americas, seven years' service). Schooling still promotes
 *   (convict, ticket of leave, free colonist), and a council member may shorten the years
 *   (`convictYears`, Macquarie in Australia's council).
 * - **Liberty.** Each convict working in a colony cuts the bells that go to its Sons of Liberty by
 *   `liberty` (5%), to at most `libertyCap` (50%). The nation's Congress still counts every bell.
 * - **Asking and petitioning.** A nation may ask the Crown for convicts (labour): while it asks, its
 *   transports carry `askMul` times as many. Once its liberty (rebels in percent, as for declaring
 *   independence) reaches `petitionLiberty` it may petition to end transportation: no more
 *   transports, and its crosses (free immigration) rise by `petitionCrosses`.
 *
 * Nothing here draws on the game's random numbers: arrivals and sentences follow the calendar.
 * The words are plain and nothing is played for effect (australia.md, "Care with the subject").
 */
import { modifiers, addOf } from './scenarios/modifiers.js';
import { calendarOf, mechanicsOf, nationOf, term, Term, yearOf, yearValue } from './scenarios/index.js';
import type { ConvictPolicy, ConvictRules, ConvictTransport } from './scenarios/types.js';
import { colonyWorkers, createUnit, message, player } from './queries.js';
import { fail } from './errors.js';
import { colonyReport, sonsOfLiberty } from './production.js';
import { systemsOf } from './playerkind.js';
import { track } from './telemetry.js';
import { UNIT_TYPES } from './rules/units.js';
import { CONVICT_AI } from './rules/convicts.js';

export { CONVICTS, CONVICT_AI } from './rules/convicts.js';
import type { PlayerId } from './rules/nations.js';
import type { Colony, ConvictBook, GameState, Player, Unit } from './types.js';
import { colonyList, unitList } from './unitindex.js';

/** The game's convict rules, or undefined when it has none (off, or an option not chosen). */
export function convictRules(s: GameState): ConvictRules | undefined {
  const rules = mechanicsOf(s).convicts;
  if (!rules || (rules.option && !s.config.convicts)) return undefined;
  return rules;
}

/** Whether the scenario offers convict transport as a New game option (the Americas). */
export function convictsOption(rules: ConvictRules | false | undefined): boolean {
  return !!rules && !!rules.option;
}

/** The nation's transportation in the rules, if it is one the Crown sends convicts to. */
export function transportOf(rules: ConvictRules, nation: PlayerId): ConvictTransport | undefined {
  return rules.transports[nation];
}

/** The nation's convict book, made on first use. */
function bookOf(p: Player): ConvictBook {
  return (p.convicts ??= { landed: 0, tickets: 0, freed: 0 });
}

/** Whether transportation to the nation runs in this year: its years, no petition, still under the Crown. */
export function transportationRuns(s: GameState, p: Player, year = yearOf(s.turn, calendarOf(s)).year): boolean {
  const rules = convictRules(s);
  const t = rules && transportOf(rules, p.id);
  if (!t || !systemsOf(p).crown || p.independence !== 'none' || p.convicts?.ended !== undefined) return false;
  return year >= t.from && year <= t.to;
}

/** Whether transportation to the nation is still to come or running (it may yet ask or petition). */
function transportationAhead(s: GameState, p: Player): boolean {
  const rules = convictRules(s);
  const t = rules && transportOf(rules, p.id);
  if (!t || !systemsOf(p).crown || p.independence !== 'none' || p.convicts?.ended !== undefined) return false;
  return yearOf(s.turn, calendarOf(s)).year <= t.to;
}

/** Years a unit's present term lasts: to a ticket of leave for a convict, to freedom for a holder; shortened by the council. */
export function termYears(s: GameState, rules: ConvictRules, u: Unit): number {
  const base = UNIT_TYPES[u.type].sentence === 'convict' ? rules.ticketYears : rules.freeYears;
  return Math.max(1, base + addOf(modifiers(s, u.owner, 'convictYears')));
}

/** Years left of a convict's or ticket-of-leave holder's present term (at least 0), for the interface. */
export function yearsLeft(s: GameState, u: Unit): number | undefined {
  const rules = convictRules(s);
  if (!rules || !UNIT_TYPES[u.type].sentence) return undefined;
  const cal = calendarOf(s);
  const served = yearValue(s.turn, cal) - yearValue(u.servedSince ?? s.turn, cal);
  return Math.max(0, Math.ceil(termYears(s, rules, u) - served));
}

/** A unit's sentence in words, for the interface: "Ticket of leave in 3 years." Undefined for a free unit. */
export function sentenceText(s: GameState, u: Unit): string | undefined {
  const left = yearsLeft(s, u);
  if (left === undefined) return undefined;
  const rules = convictRules(s)!;
  const goal = UNIT_TYPES[u.type].sentence === 'convict' && rules.freeYears > 0 ? 'Ticket of leave' : 'Free';
  return left <= 0 ? `${goal} at the start of next year.` : `${goal} in ${left} ${left === 1 ? 'year' : 'years'}.`;
}

/**
 * Once a round (turn.ts), on the last round of a year: convicts and ticket-of-leave holders who
 * have served their term move on, then the coming year's transports land.
 */
export function processConvicts(s: GameState): void {
  const rules = convictRules(s);
  if (!rules) return;
  const cal = calendarOf(s);
  const next = yearOf(s.turn + 1, cal).year;
  if (next === yearOf(s.turn, cal).year) return;
  serveSentences(s, rules, s.turn + 1);
  for (const p of s.players) if (transportationRuns(s, p, next)) landTransport(s, rules, p, next);
}

/** Moves on every convict and ticket-of-leave holder whose term is served by the turn `at`. */
function serveSentences(s: GameState, rules: ConvictRules, at: number): void {
  const cal = calendarOf(s);
  const now = yearValue(at, cal);
  const tickets = new Map<PlayerId, number>();
  const freed = new Map<PlayerId, number>();
  for (const u of unitList(s)) {
    const sentence = UNIT_TYPES[u.type].sentence;
    if (!sentence) continue;
    if (u.servedSince === undefined) {
      u.servedSince = at;
      continue;
    }
    if (now - yearValue(u.servedSince, cal) < termYears(s, rules, u)) continue;
    const p = s.players.find((q) => q.id === u.owner);
    if (sentence === 'convict' && rules.freeYears > 0) {
      u.type = 'ticketOfLeave';
      u.servedSince = at;
      tickets.set(u.owner, (tickets.get(u.owner) ?? 0) + 1);
      if (p) bookOf(p).tickets++;
      track(u.owner, 'convicts:ticket of leave');
    } else {
      u.type = 'freeColonist';
      delete u.servedSince;
      freed.set(u.owner, (freed.get(u.owner) ?? 0) + 1);
      if (p) bookOf(p).freed++;
      track(u.owner, 'convicts:free');
    }
  }
  for (const [owner, n] of tickets) message(s, n === 1 ? 'A convict has served the years for a ticket of leave and may now work for wages.' : `${n} convicts have served the years for a ticket of leave and may now work for wages.`, owner);
  for (const [owner, n] of freed) {
    const who = rules.freeYears > 0 ? (n === 1 ? 'A ticket-of-leave holder has' : `${n} ticket-of-leave holders have`) : n === 1 ? 'A convict has' : `${n} convicts have`;
    message(s, `${who} served the sentence and ${n === 1 ? 'is' : 'are'} now free.`, owner);
  }
}

/**
 * Where a nation's transport lands: the colony with the most food to spare this turn, the oldest
 * first among equals (with one colony, its first). Landing every convict in the first colony starved
 * them there in the computer games (australia.md, Implementation (step 5)).
 */
export function landingColony(s: GameState, nation: PlayerId): Colony | undefined {
  let best: Colony | undefined;
  let spare = -Infinity;
  for (const c of colonyList(s)) {
    if (c.owner !== nation) continue;
    const food = colonyReport(s, c).net.food;
    if (food > spare) {
      best = c;
      spare = food;
    }
  }
  return best;
}

/** The year's transport to one nation: its convicts on the docks of its first colony. */
function landTransport(s: GameState, rules: ConvictRules, p: Player, year: number): void {
  const t = transportOf(rules, p.id)!;
  const book = bookOf(p);
  const owed = Math.round(((book.owed ?? 0) + t.perYear * (book.asked ? rules.askMul : 1)) * 1e6) / 1e6;
  const n = Math.floor(owed);
  book.owed = owed - n;
  if (n <= 0) return;
  const colony = landingColony(s, p.id);
  if (!colony) return;
  for (let i = 0; i < n; i++) {
    const u = createUnit(s, p.id, 'convict', { kind: 'map', x: colony.x, y: colony.y });
    u.servedSince = s.turn + 1;
  }
  book.landed += n;
  track(p.id, 'convicts:landed', n);
  message(s, `${Term(s, 'crown')}'s transport lands ${n === 1 ? 'a convict' : `${n} convicts`} at ${colony.name} (${year}).`, p.id, colony);
}

/**
 * The share of the nation's colonists, across its colonies, in the Sons of Liberty: the measure for
 * declaring independence (independence.ts `rebelShare`, the same sum, not imported here to keep the
 * colony's imports free of independence.ts).
 */
export function libertyShare(s: GameState, nation: PlayerId): number {
  let pop = 0;
  let rebels = 0;
  for (const c of colonyList(s)) {
    if (c.owner !== nation) continue;
    const n = colonyWorkers(s, c).length;
    pop += n;
    rebels += (n * sonsOfLiberty(s, c, n)) / 100;
  }
  return pop ? Math.round((rebels / pop) * 100) : 0;
}

/** The bells a colony's convicts leave for its Sons of Liberty, of `bells` made (all of them without convicts). */
export function convictLiberty(s: GameState, colony: Colony, bells: number): number {
  const rules = convictRules(s);
  if (!rules || bells <= 0) return bells;
  const cut = libertyCut(s, colony, rules);
  return cut > 0 ? Math.round(bells * (1 - cut)) : bells;
}

/** The share of a colony's liberty its convicts cut (0 to `libertyCap`). */
export function libertyCut(s: GameState, colony: Colony, rules = convictRules(s)): number {
  if (!rules) return 0;
  let convicts = 0;
  for (const u of colonyWorkers(s, colony)) if (UNIT_TYPES[u.type].sentence === 'convict') convicts++;
  return Math.min(rules.libertyCap, Math.round(convicts * rules.liberty * 1e6) / 1e6);
}

/** The crosses a nation's colonies add to free immigration: more once it has ended transportation. */
export function convictCrosses(s: GameState, p: Player, crosses: number): number {
  if (p.convicts?.ended === undefined || crosses <= 0) return crosses;
  const rules = convictRules(s);
  return rules ? Math.round(crosses * (1 + rules.petitionCrosses)) : crosses;
}

/** Why the nation may not ask for convicts (or stop asking), or null. */
export function cannotAsk(s: GameState, nation: PlayerId): string | null {
  const rules = convictRules(s);
  if (!rules) return 'There is no convict transport in this game.';
  const p = player(s, nation);
  if (!transportOf(rules, nation)) return `${Term(s, 'crown')} transports no convicts to ${nationOf(s, nation).name}'s colonies.`;
  if (!transportationAhead(s, p)) return 'Transportation to your colonies has ended.';
  return null;
}

/** The nation asks the Crown for convicts (`on`), or stops asking. */
export function askForConvicts(s: GameState, nation: PlayerId, on: boolean): string {
  const reason = cannotAsk(s, nation);
  if (reason) fail(reason);
  const p = player(s, nation);
  const book = bookOf(p);
  if (!!book.asked === on) return on ? 'You are already asking for convicts.' : 'You are not asking for convicts.';
  if (on) book.asked = true;
  else delete book.asked;
  track(nation, on ? 'cmd:askConvicts' : 'cmd:stopAskingConvicts');
  const rules = convictRules(s)!;
  return on
    ? `You ask ${term(s, 'crown')} for convicts: its transports will carry ${rules.askMul} times as many.`
    : `You no longer ask ${term(s, 'crown')} for convicts.`;
}

/** Why the nation may not petition to end transportation now, or null. */
export function cannotPetition(s: GameState, nation: PlayerId): string | null {
  const rules = convictRules(s);
  if (!rules) return 'There is no convict transport in this game.';
  const p = player(s, nation);
  if (!transportOf(rules, nation)) return `${Term(s, 'crown')} transports no convicts to ${nationOf(s, nation).name}'s colonies.`;
  if (!transportationAhead(s, p)) return 'Transportation to your colonies has ended.';
  // Nothing to petition against before the first transport.
  const from = transportOf(rules, nation)!.from;
  if (yearOf(s.turn, calendarOf(s)).year < from) return `Transportation to your colonies begins in ${from}.`;
  const share = libertyShare(s, nation);
  if (share < rules.petitionLiberty) return `Only ${share}% of colonists support liberty; a petition needs ${rules.petitionLiberty}%.`;
  return null;
}

/** The nation petitions the Crown to end transportation: no more convicts land, and crosses rise. */
export function petitionToEndTransportation(s: GameState, nation: PlayerId): string {
  const reason = cannotPetition(s, nation);
  if (reason) fail(reason);
  const p = player(s, nation);
  const book = bookOf(p);
  book.ended = s.turn;
  delete book.asked;
  track(nation, 'cmd:petitionConvicts');
  const rules = convictRules(s)!;
  const text = `${Term(s, 'crown')} grants ${nationOf(s, nation).name}'s petition: no more convicts will be transported to its colonies. Free settlers are readier to come (crosses +${Math.round(rules.petitionCrosses * 100)}%).`;
  message(s, text);
  return text;
}

/** The nation's convict policy as a computer player at its level (the scenario's, or `CONVICT_AI`). */
export function convictPolicy(rules: ConvictRules, level: keyof typeof CONVICT_AI): ConvictPolicy {
  return rules.ai?.[level] ?? CONVICT_AI[level];
}

/**
 * A computer nation's convict choices at the start of its turn (ai/index.ts): it asks for convicts
 * while its colonies are short of labour by its policy, stops asking once they are not, and
 * petitions once its liberty reaches its policy's mark.
 */
export function runConvictAi(s: GameState, p: Player): void {
  const rules = convictRules(s);
  if (!rules || !transportOf(rules, p.id) || !transportationAhead(s, p)) return;
  const policy = convictPolicy(rules, p.ai ?? 'naive');
  if (policy.petitionAt !== null && libertyShare(s, p.id) >= Math.max(policy.petitionAt, rules.petitionLiberty) && !cannotPetition(s, p.id)) {
    petitionToEndTransportation(s, p.id);
    return;
  }
  let colonies = 0;
  let people = 0;
  for (const c of colonyList(s)) {
    if (c.owner !== p.id) continue;
    colonies++;
    people += colonyWorkers(s, c).length;
  }
  // Short of labour, and with food to feed more: a transport's convicts would otherwise starve.
  const short = colonies > 0 && people / colonies < policy.askBelow && (landingColony(s, p.id) ? colonyReport(s, landingColony(s, p.id)!).net.food > 0 : false);
  if (short !== !!p.convicts?.asked) askForConvicts(s, p.id, short);
}
