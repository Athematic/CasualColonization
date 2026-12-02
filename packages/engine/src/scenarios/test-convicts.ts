/**
 * The hidden test scenario for convict transport (australia.md A11, Australia step 5), for
 * convicts.test.ts, the tournament (`--scenario test-convicts`) and the browser check (a game code
 * opens it): the Americas with
 * convict transport always on, at Australia's rules (four years to a ticket of leave, four more to
 * freedom) and an Australian rate, one convict a year to every nation from 1600 to 1775, as if every
 * colony were a penal colony. Australia's own map needs Beta 4's hexes; this square map carries the
 * rules until it exists. Registered in the engine (scenarios/index.ts), unlike Beta 3's test
 * scenarios, so that the web game can load it for the browser check; `hidden` keeps it off the New
 * game screen.
 */
import { CONVICTS } from '../rules/convicts.js';
import { NATION_ORDER } from '../rules/nations.js';
import { AMERICAS } from './americas.js';
import type { ConvictTransport, Scenario } from './types.js';

export const TEST_CONVICTS: Scenario = {
  ...AMERICAS,
  id: 'test-convicts',
  name: 'Convicts (test)',
  hidden: true,
  mechanics: {
    ...AMERICAS.mechanics,
    convicts: {
      ...CONVICTS,
      transports: Object.fromEntries(NATION_ORDER.map((n) => [n, { from: 1600, to: 1775, perYear: 1 } satisfies ConvictTransport])),
    },
  },
};
