/**
 * Convict transport's default rules (docs/design/australia.md A11; the engine is convicts.ts). A
 * leaf table, so scenario data can build on it.
 */
import type { ConvictPolicy, ConvictRules } from '../scenarios/types.js';

/** The rules' defaults (australia.md A11), for a scenario to spread and add its transports to. */
export const CONVICTS: Omit<ConvictRules, 'transports'> = {
  ticketYears: 4,
  freeYears: 4,
  liberty: 0.05,
  libertyCap: 0.5,
  petitionLiberty: 30,
  petitionCrosses: 0.25,
  askMul: 2,
};

/**
 * The computer players' convict policy by level (australia.md, "Computer players in full"): Naive
 * takes all and never petitions; Competent asks while short of labour and petitions at 40%;
 * Combative asks and petitions late; Creative never asks and petitions as soon as it may.
 */
export const CONVICT_AI: Record<'naive' | 'competent' | 'combative' | 'creative', ConvictPolicy> = {
  naive: { askBelow: 0, petitionAt: null },
  competent: { askBelow: 5, petitionAt: 40 },
  combative: { askBelow: 99, petitionAt: 60 },
  creative: { askBelow: 0, petitionAt: 0 },
};
