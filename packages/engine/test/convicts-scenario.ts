/**
 * The hidden test scenario for convict transport (australia.md A11, Australia step 5), registered
 * on import, for convicts.test.ts and the tournament (`--scenario test-convicts`): the Americas with
 * convict transport always on, at Australia's rules (four years to a ticket of leave, four more to
 * freedom) and an Australian rate, one convict a year to every nation from 1600 to 1775, as if every
 * colony were a penal colony. Australia's own map needs Beta 4's hexes; this square map carries the
 * rules until it exists.
 */
import { AMERICAS, CONVICTS, NATION_ORDER, registerScenario, type ConvictTransport, type Scenario } from '../src/index.js';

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

registerScenario(TEST_CONVICTS);
