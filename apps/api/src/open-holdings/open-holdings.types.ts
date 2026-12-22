export type OpenHoldingsWorld = 'armory' | 'quartermaster';

/** One thing a soldier is still signed for. A serialized item is one line per מסד; anything else is one line per item. */
export type OpenHoldingLine = {
  itemId: string;
  item: string;
  /** Only the armory has serials; a bulk item and all of אפסנאות read by quantity. */
  serial: string | null;
  /** Units still out there, stored ones already taken off. */
  outstanding: number;
  /** Units signed to him but sitting in the armory under אפסון: not something to chase. */
  stored: number;
};

export type OpenHoldingSoldier = {
  id: string;
  name: string;
  personalNumber: string | null;
  /** Code of his company, never its name: the name can change. */
  company: string;
  /** False for a soldier released while still signed on gear: the case that slips through. */
  isActive: boolean;
  outstanding: number;
  stored: number;
  lines: OpenHoldingLine[];
};

export type OpenHoldingTotal = {
  itemId: string;
  item: string;
  outstanding: number;
  stored: number;
  /** Per company code, so the grid reads company by company and in total at once. */
  byCompany: Record<string, { outstanding: number; stored: number }>;
};

export type OpenHoldingsReport = {
  world: OpenHoldingsWorld;
  /** The company asked for, or '' for all of them. */
  company: string;
  /** True when only chosen soldiers were asked for, so a file can say it is not the company's whole list. */
  onlySelected: boolean;
  companies: { code: string; name: string }[];
  generatedAt: string;
  totals: OpenHoldingTotal[];
  soldiers: OpenHoldingSoldier[];
};

/** The same soldiers read in each world, for the file that carries both. */
export type CombinedOpenHoldings = { armory: OpenHoldingsReport; quartermaster: OpenHoldingsReport };
