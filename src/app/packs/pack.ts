import { rarityRank } from '../data/card-sort';
import { CatalogCard, RarityTier, rarityTier } from '../data/models';

/**
 * One slot's odds, as relative weights by rarity code (as the catalog stores it, upper case). `@rare` and
 * `@ultra` stand for any rarity of that tier the layout doesn't name, so new chase rarities still turn up.
 * Rarities the set doesn't have drop out and the rest share their weight.
 */
type Odds = Record<string, number>;

interface Slot {
  count: number;
  odds: Odds;
}

const COMMON: Odds = { C: 1 };
const UNCOMMON: Odds = { U: 1 };

/**
 * Real booster layouts. Publishers rarely print odds, so the hit slots use community pull data
 * (late 2026); alt-art parallels aren't separate catalog cards, so their share goes to the rest.
 */
const LAYOUTS: Record<string, Slot[]> = {
  // 7 cards: 4 C, 2 U, 1 R or better; a Double Rare in about 1 pack in 3 (palworldtcg.gg / TCGTalk).
  palworld: [
    { count: 4, odds: COMMON },
    { count: 2, odds: UNCOMMON },
    { count: 1, odds: { R: 67, RR: 33, '@ultra': 1 } },
  ],
  // 12 cards: 7 C, 3 U, 1 R, then a foil hit: R 62%, SR 27%, SEC about 2% (Bandai layout, InkSight odds).
  digimon: [
    { count: 7, odds: COMMON },
    { count: 3, odds: UNCOMMON },
    { count: 1, odds: { R: 1 } },
    { count: 1, odds: { R: 62, SR: 27, SEC: 2.1, '@ultra': 0.4 } },
  ],
  // Scarlet & Violet era, 10 cards: 4 C, 3 U, 2 reverse holos (the second can be an Illustration Rare or
  // better) and a rare slot. Older sets' Rare Holo and V-era codes fall into the same slots.
  pokemon: [
    { count: 4, odds: COMMON },
    { count: 3, odds: UNCOMMON },
    { count: 1, odds: { C: 55, U: 33, R: 12 } },
    { count: 1, odds: { C: 50, U: 26, R: 8, IR: 7.7, SIR: 3.1, ACE: 5 } },
    { count: 1, odds: { R: 72, RH: 30, RR: 17, UR: 6.7, HR: 1.9, '@rare': 10, '@ultra': 1.5 } },
  ],
  // Play Booster, 14 cards: 7 C (one is the land), 3 U, a rare (mythic about 1 in 7), a wildcard and a foil.
  mtg: [
    { count: 7, odds: { COMMON: 1 } },
    { count: 3, odds: { UNCOMMON: 1 } },
    { count: 1, odds: { RARE: 86.5, MYTHIC: 13.5 } },
    { count: 1, odds: { COMMON: 40, UNCOMMON: 40, RARE: 17, MYTHIC: 3 } },
    { count: 1, odds: { COMMON: 58, UNCOMMON: 33, RARE: 7, MYTHIC: 2 } },
  ],
  // Core set, 9 cards: 7 C, 1 R and a foil: Super most packs, Ultra 1 in 6, Secret 1 in 12.
  yugioh: [
    { count: 7, odds: COMMON },
    { count: 1, odds: { R: 1 } },
    { count: 1, odds: { SR: 73, UR: 16.7, SCR: 8.3, QCSR: 1.5, '@ultra': 0.5 } },
  ],
};

const FALLBACK_SIZE = 10;

export function packSize(gameId: string): number {
  const layout = LAYOUTS[gameId];
  return layout ? layout.reduce((sum, slot) => sum + slot.count, 0) : FALLBACK_SIZE;
}

type Random = () => number;

/**
 * A booster from one set, in reveal order: lowest rarity first, the best card last. Uses the game's real
 * layout when the set has a card for every slot; anything else (promos, trial decks, all-foil sets) gets
 * a generic pack.
 */
export function openPack(cards: CatalogCard[], gameId: string, random: Random = Math.random): CatalogCard[] {
  if (!cards.length) return [];
  const layout = LAYOUTS[gameId];
  const pack = (layout && slotPack(cards, layout, random)) || genericPack(cards, packSize(gameId), random);
  return pack
    .map((card, index) => ({ card, index, rank: rarityRank(card) }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map(item => item.card);
}

interface Option {
  weight: number;
  cards: CatalogCard[];
}

function slotPack(cards: CatalogCard[], layout: Slot[], random: Random): CatalogCard[] | null {
  const named = new Set(layout.flatMap(slot => Object.keys(slot.odds)).filter(key => !key.startsWith('@')));
  const byRarity = new Map<string, CatalogCard[]>();
  for (const card of cards) {
    const key = card.rarity.toUpperCase();
    byRarity.set(key, [...(byRarity.get(key) ?? []), card]);
  }
  const unnamed = (tier: RarityTier) => cards.filter(card => !named.has(card.rarity.toUpperCase()) && rarityTier(card) === tier);
  const optionsOf = (odds: Odds): Option[] =>
    Object.entries(odds)
      .map(([key, weight]) => ({ weight, cards: key.startsWith('@') ? unnamed(key.slice(1) as RarityTier) : (byRarity.get(key) ?? []) }))
      .filter(option => option.cards.length && option.weight > 0);

  const slots = layout.map(slot => ({ count: slot.count, options: optionsOf(slot.odds) }));
  if (slots.some(slot => !slot.options.length)) return null;

  const pulled = new Set<string>();
  const pack: CatalogCard[] = [];
  for (const slot of slots) {
    for (let n = 0; n < slot.count; n++) pack.push(pick(roll(slot.options, random).cards, pulled, random));
  }
  return pack;
}

function roll(options: Option[], random: Random): Option {
  let left = random() * options.reduce((sum, option) => sum + option.weight, 0);
  for (const option of options) {
    left -= option.weight;
    if (left < 0) return option;
  }
  return options[options.length - 1];
}

/** Odds that a generic pack's last slot is a chase card, then a gold-tier one. */
const ULTRA_ODDS = 0.1;
const RARE_ODDS = 0.45;

interface Bucket {
  rank: number;
  cards: CatalogCard[];
}

/** Fillers lean hard on the lowest rarity, one slot is a step up, and the last slot rolls for a rare or better. */
function genericPack(cards: CatalogCard[], size: number, random: Random): CatalogCard[] {
  const buckets = bucketsOf(cards);
  const common = buckets.filter(bucket => rarityTier(bucket.cards[0]) === 'common');
  const low = common.length ? common : buckets;
  const pulled = new Set<string>();
  const pack: CatalogCard[] = [];
  const take = (bucket: Bucket) => pack.push(pick(bucket.cards, pulled, random));

  for (let slot = 0; slot < Math.max(0, size - 2); slot++) take(weighted(low, random));
  if (size >= 2) take(low.length > 1 ? low[1 + Math.floor(random() * (low.length - 1))] : low[0]);
  take(hitBucket(buckets, low, random));
  return pack;
}

function bucketsOf(cards: CatalogCard[]): Bucket[] {
  const byRank = new Map<number, CatalogCard[]>();
  for (const card of cards) {
    const rank = rarityRank(card);
    const bucket = byRank.get(rank);
    if (bucket) bucket.push(card);
    else byRank.set(rank, [card]);
  }
  return [...byRank].map(([rank, cards]) => ({ rank, cards })).sort((a, b) => a.rank - b.rank);
}

/** Each step up is a quarter as likely as the one below it. */
function weighted(buckets: Bucket[], random: Random): Bucket {
  const weights = buckets.map((_, index) => 0.25 ** index);
  let roll = random() * weights.reduce((sum, weight) => sum + weight, 0);
  for (let index = 0; index < buckets.length; index++) {
    roll -= weights[index];
    if (roll < 0) return buckets[index];
  }
  return buckets[0];
}

function hitBucket(buckets: Bucket[], low: Bucket[], random: Random): Bucket {
  const ultra = buckets.filter(bucket => rarityTier(bucket.cards[0]) === 'ultra');
  const rare = buckets.filter(bucket => rarityTier(bucket.cards[0]) === 'rare');
  const roll = random();
  if (ultra.length && roll < ULTRA_ODDS) return ultra[Math.floor(random() * ultra.length)];
  if (rare.length && roll < RARE_ODDS) return rare[Math.floor(random() * rare.length)];
  return low.at(-1)!;
}

/** No repeats inside one pack unless the set is too small to avoid them. */
function pick(cards: CatalogCard[], pulled: Set<string>, random: Random): CatalogCard {
  const fresh = cards.filter(card => !pulled.has(card.id));
  const from = fresh.length ? fresh : cards;
  const card = from[Math.floor(random() * from.length)];
  pulled.add(card.id);
  return card;
}
