import { CatalogCard } from '../data/models';
import { openPack, packSize } from './pack';

function card(game: string, index: number, rarity: string): CatalogCard {
  const number = `BT1-${String(index).padStart(3, '0')}`;
  return {
    id: `${game}:${number}`,
    game,
    number,
    setCode: 'BT1',
    setName: '',
    name: number,
    type: '',
    color: '',
    rarity,
    image: '',
    sortKey: number,
    printings: [],
  };
}

function setOf(game: string, counts: Record<string, number>): CatalogCard[] {
  let index = 0;
  return Object.entries(counts).flatMap(([rarity, count]) => Array.from({ length: count }, () => card(game, index++, rarity)));
}

const digimon = setOf('digimon', { C: 30, U: 20, R: 10, SR: 5, SEC: 2 });
const palworld = setOf('palworld', { C: 34, U: 30, R: 24, RR: 12, SSS: 1 });

/** A seeded generator, so the odds tests are the same on every run. */
function seeded(seed: number): () => number {
  return () => {
    seed = (seed * 1664525 + 1013904223) % 2 ** 32;
    return seed / 2 ** 32;
  };
}

const count = (pack: CatalogCard[], rarity: string) => pack.filter(c => c.rarity === rarity).length;

describe('openPack', () => {
  it('fills a Digimon pack like the real one, without repeats, best card last', () => {
    const pack = openPack(digimon, 'digimon', seeded(1));
    expect(pack.length).toBe(packSize('digimon'));
    expect(pack.length).toBe(12);
    expect(new Set(pack.map(c => c.id)).size).toBe(12);
    expect(count(pack, 'C')).toBe(7);
    expect(count(pack, 'U')).toBe(3);
    expect(count(pack, 'R') + count(pack, 'SR') + count(pack, 'SEC')).toBe(2);
    const ranks = pack.map(c => ['C', 'U', 'R', 'SR', 'SEC'].indexOf(c.rarity));
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
  });

  it('hits Digimon Super and Secret Rares at real-world rates', () => {
    const random = seeded(42);
    let super_ = 0;
    let secret = 0;
    for (let i = 0; i < 4000; i++) {
      const pack = openPack(digimon, 'digimon', random);
      super_ += count(pack, 'SR');
      secret += count(pack, 'SEC');
    }
    expect(super_ / 4000).toBeGreaterThan(0.26);
    expect(super_ / 4000).toBeLessThan(0.33);
    expect(secret / 4000).toBeGreaterThan(0.012);
    expect(secret / 4000).toBeLessThan(0.035);
  });

  it('gives Palworld 7 cards with a Double Rare about one pack in three', () => {
    const random = seeded(7);
    let doubles = 0;
    for (let i = 0; i < 3000; i++) {
      const pack = openPack(palworld, 'palworld', random);
      expect(pack.length).toBe(7);
      expect(count(pack, 'C')).toBe(4);
      expect(count(pack, 'U')).toBe(2);
      expect(count(pack, 'SSS')).toBe(0);
      doubles += count(pack, 'RR');
    }
    expect(doubles / 3000).toBeGreaterThan(0.29);
    expect(doubles / 3000).toBeLessThan(0.37);
  });

  it('falls back to a generic pack when the set has no card for a slot', () => {
    const trial = setOf('palworld', { TD: 20, TDR: 2 });
    expect(openPack(trial, 'palworld', seeded(3)).length).toBe(7);
  });

  it('copes with a tiny set by allowing repeats', () => {
    expect(openPack([card('digimon', 1, 'P')], 'digimon').length).toBe(12);
    expect(openPack([], 'digimon')).toEqual([]);
  });
});
