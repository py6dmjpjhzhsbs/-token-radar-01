// The token radar's model (radar-2): one sealed snapshot of the protocol universe in, one ranked
// board out.
//
// The board ranks every protocol the radar may rank: each of the snapshot's watchlist slugs, plus
// every other pre-token protocol the house rule allows. There is no TVL cut beyond the snapshot's
// own $5,000,000 floor: on this snapshot that is 198 rows (40 watchlist, 158 early). A protocol is
// pre-token when its record carries no token (no market cap, no CoinGecko id, no symbol); the
// snapshot's live-token protocols are kept apart and shown with the market's own values, never
// mixed into the ranking.
//
// A protocol is rankable only when the house watchlist rule would allow it: pre-token, its
// category is not CEX, Bridge, Canonical Bridge, Liquid Staking, Liquid Restaking or Restaked
// BTC, its name carries no version marker (a trailing V2, v2 or 2.0), no whole word wrapped,
// staked or staking, and it does not begin with an exchange's name (Binance, Coinbase, Bybit,
// Kraken, Bitget, OKX, Bitfinex, Gemini). That is the rule that keeps WBTC, Binance staked ETH
// and USDT0 off the watchlist: each is a wrapped or staked product of a token that already
// trades, so none of them ranks here either, whatever its TVL.
//
// Implied value follows only from the snapshot's own figures, one function for every row, no
// protocol name ever special-cased:
//
//   implied = round( tvl_usd
//                    x category_multiple
//                    x size_multiplier
//                    x growth_multiplier
//                    x maturity_multiplier
//                    x chain_multiplier )
//
//   category_multiple  the category's mcap/TVL, calibrated from the snapshot's own live
//                      protocols (see CATEGORY_MULTIPLES below); a category with no live
//                      comps, or a null category, falls back to base_multiple, the global
//                      median. A category's multiple is its valuation anchor: it is also the
//                      category-heat read, because it is the market's own pricing of that
//                      kind of protocol.
//   size_multiplier    (50,000,000 / tvl_usd) ^ 0.6, clamped to [0.15, 1]. The market pays
//                      less per TVL dollar as a protocol grows: among the snapshot's live
//                      protocols the median mcap/TVL is 0.423 below $50M of TVL, 0.172 at
//                      $50-200M, 0.082 at $200M-1B, 0.032 at $1-5B and 0.075 above $5B. The
//                      0.6 power law tracks those bands (0.58 / 0.23 / 0.15 / 0.15 at the
//                      band midpoints) and the 0.15 floor stops the biggest protocols being
//                      priced on the noisiest band.
//   growth_multiplier  1 + clamp(change_7d, -60, 120) / 100 x 0.5. Seven-day TVL growth,
//                      winsorized so one week cannot dominate a valuation: the pre-token
//                      median change_7d is -6.8%, and the largest reported week is +4,448%.
//                      A missing change_7d counts as 0.
//   maturity_multiplier  0.6 + min(age_days, 1095) / 1095 x 0.4. Age is the days from
//                      listed_at to the snapshot's as_of, the record of how long the protocol
//                      has run with no token; an unlisted age counts as 365 days. Older
//                      protocols earn up to the full 1.0, younger ones start at 0.6.
//   chain_multiplier   1 + 0.02 x min(chains - 1, 5), at most 1.10. Each extra chain, up to
//                      five, adds 2%: a protocol live on several chains has more surface for
//                      a token to be worth something. The pre-token median is 1 chain.
//
// Calibration of CATEGORY_MULTIPLES, recomputed from the 2026-11-14 snapshot and frozen here so
// the board is reproducible: take the 128 live protocols with mcap_usd > 0 and tvl_usd > 0,
// winsorize each mcap/TVL at 3.0 (a token worth more than 3x its TVL is a pricing outlier, not
// a valuation anchor: one live prediction-market protocol records a 400x ratio on $6.6M of
// TVL), take the median per category, shrink it toward the global winsorized median 0.223 with
// four pseudo-observations ((n x median + 4 x 0.223) / (n + 4)), cap the result at 1.0 (no
// category's token is worth more than its TVL on the median evidence) and round to two
// decimals. Single-comp categories are therefore pulled most of the way to the global median:
// Risk Curators rests on one live comp (api3, $11.8M TVL) and lands at 0.77, Chain on one
// (astar-dapps-staking) at 0.78, Prediction Market on one (rain, winsorized from 400x) at
// 0.78. Categories whose live comps are themselves large carry low multiples on the evidence:
// Onchain Capital Allocator 0.15 (concrete and grove-finance, both over $1B of TVL, at 0.019
// and 0.006), Liquid Staking 0.10, Staking Pool 0.15. The table below lists every category
// the snapshot's live set covers; anything else uses base_multiple.
//
// The farm plan is five steps per row, derived from the protocol's own record (category,
// chains, TVL, age) and nothing else. The wording is honest throughout: a protocol's record
// shows no token, so no step promises a token, a distribution or a date, and no step invents
// a protocol-specific programme. Each step carries what it costs and how long it takes.
//
// Determinism: the model reads only the snapshot. Age is counted from the snapshot's as_of
// (2026-11-14); there is no Date.now(), no random number and no other clock, so two runs of
// main.ts write the same bytes. Ties in implied value break on slug, so the ranking is total.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/**
 * The model's constants, as the dashboard states them and the sandbox may change them.
 * base_multiple is the fallback multiple: the global median mcap/TVL of the snapshot's live
 * protocols (0.223, rounded to 0.22), used for a category with no live comps and for a null
 * category. Every other category uses its row of category_multiples.
 */
export interface ModelConstants {
  base_multiple: number;
  category_multiples: Record<string, number>;
  size_reference_usd: number;
  size_exponent: number;
  size_floor: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  maturity_floor: number;
  maturity_range: number;
  maturity_days: number;
  unknown_age_days: number;
  chain_step: number;
  chain_max_extra: number;
}

export const MODEL: ModelConstants = {
  base_multiple: 0.22,
  // Calibrated from the snapshot's live protocols as the header describes: per-category median
  // mcap/TVL (winsorized at 3.0), shrunk toward the global median 0.223 with k = 4, capped at
  // 1.0, rounded to two decimals. n is the live-comp count behind each row.
  category_multiples: {
    'Dexs': 0.31, // n=11, median 0.342
    'RWA': 0.26, // n=9, median 0.275
    'Yield': 0.20, // n=9, median 0.191
    'Yield Aggregator': 0.24, // n=4, median 0.252
    'Lending': 0.15, // n=15, median 0.132
    'CDP': 0.20, // n=3, median 0.169
    'Basis Trading': 0.50, // n=7, median 0.654
    'Derivatives': 1.00, // n=2, median 2.947, capped
    'Risk Curators': 0.77, // n=1, median 2.975, shrunk hard toward the global median
    'Onchain Capital Allocator': 0.15, // n=2, median 0.019
    'Chain': 0.78, // n=1, median 3.000 winsorized, shrunk hard
    'Restaking': 0.16, // n=2, median 0.032
    'Staking Pool': 0.15, // n=2, median 0.003
    'Indexes': 0.19, // n=3, median 0.148
    'Privacy': 0.54, // n=3, median 0.969
    'Payments': 0.22, // n=2, median 0.223
    'Leveraged Farming': 0.21, // n=1, median 0.172
    'Liquidity Manager': 0.18, // n=1, median 0.015
    'Dual-Token Stablecoin': 0.18, // n=1, median 0.032
    'Prediction Market': 0.78, // n=1, median 3.000 winsorized, shrunk hard
    'Cross Chain Bridge': 1.00, // n=4, median 2.205, capped
    'Liquid Staking': 0.10, // n=9, median 0.041 (never ranks: excluded category)
    'Liquid Restaking': 0.26, // n=2, median 0.345 (never ranks: excluded category)
    'Bridge': 0.68, // n=6, median 0.988 (never ranks: excluded category)
    'Canonical Bridge': 0.82, // n=8, median 1.126 (never ranks: excluded category)
    'CEX': 0.12, // n=9, median 0.075 (never ranks: excluded category)
    'Collateral Management': 0.78, // n=1, median 3.000 winsorized
    'NFT Marketplace': 0.58, // n=1, median 2.002
    'Decentralized AI': 0.59, // n=1, median 2.060
    'Token Locker': 1.00, // n=2, median 3.000 winsorized, capped
    'Options': 0.48, // n=1, median 1.515
    'AI Agents': 0.44, // n=2, median 0.888
    'Launchpad': 0.20, // n=1, median 0.131
    'DOR': 0.20, // n=1, median 0.090
  },
  size_reference_usd: 50_000_000,
  size_exponent: 0.6,
  size_floor: 0.15,
  growth_weight: 0.5,
  growth_floor: -60,
  growth_cap: 120,
  maturity_floor: 0.6,
  maturity_range: 0.4,
  maturity_days: 1095,
  unknown_age_days: 365,
  chain_step: 0.02,
  chain_max_extra: 5,
};

/** The model's version label: the dashboard names it and the rules quote it. */
export const MODEL_VERSION = 'radar-2';

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
  token_status: 'pre-token';
  age_days: number | null;
  implied_value_usd: number;
  model: {
    base_multiple: number;
    growth_pct: number;
    growth_multiplier: number;
    maturity_multiplier: number;
    size_multiplier: number;
    chain_multiplier: number;
    age_days: number | null;
  };
  farm_steps: string[];
}

/** The dashboard's compact view of one row: the board's own farm plan travels with it, and the
 *  watchlist flag says whether the row is on the house watchlist (never inferred from TVL). */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  implied_value_usd: number;
  category_multiplier: number;
  size_multiplier: number;
  growth_multiplier: number;
  maturity_multiplier: number;
  chain_multiplier: number;
  watchlist: boolean;
  farm_steps: string[];
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** Everything the dashboard needs: the board, the live set, and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** The category's valuation anchor: its calibrated multiple, or the global median fallback. */
export function categoryMultiple(protocol: SnapshotProtocol, model: ModelConstants): number {
  if (protocol.category === null) return model.base_multiple;
  const m = model.category_multiples[protocol.category];
  return typeof m === 'number' && Number.isFinite(m) ? m : model.base_multiple;
}

/**
 * The size discount: the market pays less per TVL dollar as a protocol grows. A protocol at or
 * below the reference size pays the full multiple; a giant pays the floor. A non-positive TVL
 * (the snapshot's floor is $5M, so this never fires) pays the full multiple rather than NaN.
 */
export function sizeMultiplier(tvlUsd: number, model: ModelConstants): number {
  if (!(tvlUsd > 0)) return 1;
  const raw = Math.pow(model.size_reference_usd / tvlUsd, model.size_exponent);
  return Math.min(1, Math.max(model.size_floor, raw));
}

/** The multichain uplift: 2% per extra chain, up to five extra chains. */
export function chainMultiplier(chainCount: number, model: ModelConstants): number {
  const extra = Math.min(Math.max(chainCount - 1, 0), model.chain_max_extra);
  return 1 + extra * model.chain_step;
}

/** Every multiplier and the implied value one protocol gets under `model`. */
export function impliedValue(protocol: SnapshotProtocol, asOf: string, model: ModelConstants): {
  implied: number;
  categoryMult: number;
  sizeMult: number;
  growthPct: number;
  growthMult: number;
  maturityMult: number;
  chainMult: number;
  age: number | null;
} {
  const age = ageDays(asOf, protocol.listed_at);
  const categoryMult = categoryMultiple(protocol, model);
  const sizeMult = sizeMultiplier(protocol.tvl_usd, model);
  const rawGrowth = finite(protocol.change_7d, 0);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, rawGrowth));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const maturityMult = model.maturity_floor + (Math.min(Math.max(ageForModel, 0), model.maturity_days) / model.maturity_days) * model.maturity_range;
  const chainMult = chainMultiplier(protocol.chains.length, model);
  const implied = Math.max(
    1,
    Math.round(protocol.tvl_usd * categoryMult * sizeMult * growthMult * maturityMult * chainMult),
  );
  return { implied, categoryMult, sizeMult, growthPct, growthMult, maturityMult, chainMult, age };
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** A whole word wrapped, staked or staking anywhere in the name: a wrapped or staked product. */
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;

/** The house rule's exchange names: a protocol beginning with one is the exchange's own product. */
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/i;

/**
 * The categories the house watchlist rule leaves out: exchanges, bridges, and liquid staking
 * or restaking wrappers. Their token, where one exists, already trades under another name.
 */
const EXCLUDED_CATEGORIES = new Set([
  'CEX',
  'Bridge',
  'Canonical Bridge',
  'Liquid Staking',
  'Liquid Restaking',
  'Restaked BTC',
]);

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/**
 * Whether a protocol is one the board may rank: pre-token and allowed by the house watchlist
 * rule (see the header). The watchlist itself always passes this test; the rule is what keeps
 * the board's early rows honest too.
 */
export function isRankable(p: SnapshotProtocol): boolean {
  return (
    isPreToken(p) &&
    !EXCLUDED_CATEGORIES.has(p.category ?? '') &&
    !VERSIONED.test(p.name) &&
    !WRAPPED_WORD.test(p.name) &&
    !EXCHANGE_PREFIX.test(p.name)
  );
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The headline sentence's figures: how many watchlist slugs, how many rows, how many live protocols. */
export interface BoardSummary {
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug, even one the snapshot no longer carries (it cannot, but the
  // board's coverage is the gate's row and is never gambled on a missing record).
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: every other rankable pre-token protocol, at any TVL. No TVL cut beyond the
  // snapshot's own $5M floor and no cap: on this snapshot that adds 158 rows, twenty of them
  // above the watchlist floor but left off the watchlist by the house rule. A chosen protocol
  // stays chosen.
  for (const p of snapshot.protocols) {
    if (!chosen.has(p.slug) && isRankable(p)) chosen.set(p.slug, p);
  }

  const scored = [...chosen.values()].map((p) => {
    const v = impliedValue(p, snapshot.as_of, model);
    return { p, ...v };
  });
  // Total order: implied value first, slug second, so the ranking is deterministic even on ties.
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token',
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      base_multiple: s.categoryMult,
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      maturity_multiplier: round4(s.maturityMult),
      size_multiplier: round4(s.sizeMult),
      chain_multiplier: round4(s.chainMult),
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
}

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 5_000_000_000) return 250;
  if (p.tvl_usd >= 1_000_000_000) return 150;
  if (p.tvl_usd >= 100_000_000) return 100;
  return 50;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 30;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/**
 * The category's core action, in the words a farmer can follow. Every branch is a generic
 * onchain action for that kind of protocol (supply, provide, stake, mint, hedge, vote); none
 * of them names a programme, a points scheme or a reward the snapshot does not record. The
 * branches run in order, so a category that matches two (a lending CDP, a yield farm) takes
 * the first. Categories the board never ranks (exchanges, bridges, liquid-staking wrappers)
 * have no branch: the default covers anything unlisted.
 */
function actionFor(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const name = p.name;
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return `Supply $${capital} of USDC as collateral to ${name} on ${chain} and keep the position open.`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('aggregator')) return `Deposit $${capital} into a ${name} vault on ${chain} and keep the shares.`;
  if (c.includes('dex')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('liquidity manager')) return `Deposit $${capital} into a ${name} managed liquidity position on ${chain} and keep the shares.`;
  if (c.includes('leveraged farm') || c.includes('farm')) return `Deposit $${capital} into ${name}'s farm on ${chain} and keep the position open.`;
  if (c.includes('yield')) return `Provide $${capital} of liquidity to ${name}'s main pool on ${chain} and keep the position open.`;
  if (c.includes('staking') || c.includes('restak')) return `Stake $${capital} of the chain's staking asset through ${name} and keep the receipt.`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('basis')) return `Deposit $${capital} of USDC as margin on ${name} and open one small hedge.`;
  if (c.includes('prediction')) return `Fund $${capital} and place one market position on ${name}.`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${name} on ${chain}.`;
  if (c.includes('rwa')) return `Mint $${capital} of the protocol's yield asset on ${chain} and hold it.`;
  if (c.includes('btc')) return `Mint $${capital} of the BTC-backed asset through ${name} on ${chain} and hold it.`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${name} on ${chain} and keep the policy.`;
  if (c.includes('indexes') || c.includes('index')) return `Buy $${capital} of the ${name} index on ${chain} and hold it.`;
  if (c.includes('governance')) return `Lock $${capital} with ${name} on ${chain} and vote on one proposal.`;
  if (c.includes('interest rate')) return `Open a $${capital} fixed-rate position through ${name} on ${chain}.`;
  if (c.includes('options')) return `Deposit $${capital} into the ${name} options vault on ${chain} and keep the shares.`;
  if (c.includes('payments')) return `Send one payment of $${capital} through ${name} on ${chain} and keep a small balance for repeat use.`;
  if (c.includes('card')) return `Order the ${name} card, load $${capital} on ${chain}, and spend once through it.`;
  if (c.includes('otc')) return `Request one quote for $${capital} through ${name} on ${chain} and settle only inside its own app.`;
  if (c.includes('cedefi')) return `Deposit $${capital} into a managed ${name} account on ${chain} and keep the position open.`;
  if (c.includes('privacy')) return `Make one $${capital} private deposit through ${name} on ${chain} and keep the receipt.`;
  if (c.includes('chain')) return `Bridge $${capital} of USDC to ${chain} and use it in one of the chain's apps, starting with ${name}'s own app.`;
  if (c.includes('bridge')) return `Bridge $${capital} of USDC to ${chain} through ${name} and use the bridged funds in its app.`;
  return `Deposit $${capital} of USDC into ${name} on ${chain} and keep the position open.`;
}

/**
 * The weekly qualifying action, again by category: the small repeatable touch that keeps a
 * position active between snapshots. Generic verbs only, matched to what the category does.
 */
function weeklyActionFor(p: SnapshotProtocol): string {
  const c = (p.category ?? '').toLowerCase();
  if (c.includes('lend') || c.includes('cdp') || c.includes('collateral')) return 'a supply, a borrow or a repayment';
  if (c.includes('curator') || c.includes('allocator') || c.includes('aggregator')) return 'a vault deposit or a rebalance';
  if (c.includes('dex') || c.includes('yield') || c.includes('farm') || c.includes('liquidity manager')) return 'a swap, a liquidity top-up or a harvest';
  if (c.includes('staking') || c.includes('restak')) return 'a stake top-up or a reward claim';
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('basis')) return 'a small hedge or a margin top-up';
  if (c.includes('prediction')) return 'a market position or a settlement claim';
  if (c.includes('stable') || c.includes('rwa') || c.includes('btc')) return 'a mint or a redemption';
  if (c.includes('insurance')) return 'a cover renewal or a claim check';
  if (c.includes('indexes') || c.includes('index')) return 'an index buy or a rebalance';
  if (c.includes('governance')) return 'a vote or a delegation';
  if (c.includes('payments') || c.includes('card')) return 'a payment or a balance top-up';
  if (c.includes('chain') || c.includes('bridge')) return 'a swap, a bridge-in or an app transaction';
  return 'a deposit, a swap or a vote';
}

/**
 * A protocol's farm plan: five steps, each an action with a cost and a time. The plan is
 * derived from the protocol's own record (category, chains, TVL, age), never from a hand-written
 * list of names. Step 4 states the honest position: the record shows no token, so there is no
 * announced distribution and no date to wait for, and no step promises one.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const action = actionFor(p, capital, chain);
  const weekly = weeklyActionFor(p);
  return [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm, and keep its seed phrase offline. Fund it with $${capital + 10} of USDC on ${chain} for the position and gas.`,
      cost: 'about $3 of gas',
      time: '10 minutes',
    },
    {
      text: action,
      cost: `$${capital} of capital and about $${capital >= 150 ? 8 : 4} of gas`,
      time: '15 minutes to set up',
    },
    {
      text: `Do one qualifying action each week, such as ${weekly}, and hold the position for at least ${hold} days, so the activity is counted in more than one snapshot.`,
      cost: 'about $2 of gas a week',
      time: '10 minutes a week',
    },
    {
      text: `The record for ${p.name} shows no token, so there is no announced distribution and no date to wait for. Check the protocol's own points or rewards page, and claim only through a link it publishes.`,
      cost: 'nothing to check, and never pay to claim',
      time: '10 minutes',
    },
    {
      text: `Write the wallet, the dates and every transaction in a farm log, so you can repeat the position or unwind it. To exit, withdraw the position and revoke the approvals you granted.`,
      cost: 'about $3 of gas to unwind',
      time: '10 minutes',
    },
  ];
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** A board row's compact form for data.js: the board's own farm plan and watchlist flag travel
 *  with the row, so the page renders them instead of re-deriving them. */
export function radarRow(row: BoardRow, watchlist: boolean): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    implied_value_usd: row.implied_value_usd,
    category_multiplier: row.model.base_multiple,
    size_multiplier: row.model.size_multiplier,
    growth_multiplier: row.model.growth_multiplier,
    maturity_multiplier: row.model.maturity_multiplier,
    chain_multiplier: row.model.chain_multiplier,
    watchlist,
    farm_steps: row.farm_steps,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const early = board.filter((r) => !snapshot.watchlist.includes(r.slug)).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    rows: board.map((r) => radarRow(r, snapshot.watchlist.includes(r.slug))),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, size, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100) return `the board holds ${board.length} rows, fewer than the 100 the gate needs`;
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
