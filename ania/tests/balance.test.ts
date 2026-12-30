import { describe, expect, test } from 'vitest';
import { allSpecies, isDamagingMove, isSpecial, moveStats, sleepMoves, unreliableSleepMoves } from '../src/data/index.ts';
import { battleScore, EFFECTIVENESS, effectiveness } from '../src/gen/balance.ts';
import { compareTeams, realisticWinRate } from '../src/gen/battle.ts';
import { DEFAULT_OPTIONS, generatePasses, type RandomOptions } from '../src/gen/random.ts';
import type { PokemonDraft } from '../src/gen/validate.ts';

const TAMED: RandomOptions = {
  ...DEFAULT_OPTIONS, moves: 'todo-vale', damaging: 'dos', sameTypeMove: true, sleep: 'poco-fiables',
  evs: 'equitativos', ability: 'aleatoria', item: 'aleatorio-util',
};
const BALANCED: RandomOptions = { ...TAMED, balance: 'pokemon' };

const draft = (species: number, moves: number[]): PokemonDraft => ({
  species, moves, ability: 1, heldItem: 0, nature: 0,
  evs: { hp: 85, atk: 85, def: 85, spe: 85, spa: 85, spd: 85 },
  ivs: { hp: 31, atk: 31, def: 31, spe: 31, spa: 31, spd: 31 },
});

describe('datos de combate', () => {
  test('la categoría de Showdown coincide con la lista de estado propia', () => {
    for (let move = 1; move <= 467; move++) {
      expect(moveStats[move]!.category !== 'status', String(move)).toBe(isDamagingMove(move));
    }
  });

  test('son los valores de Gen 4 y no los actuales', () => {
    expect(moveStats[434]!.power).toBe(140); // Cometa Draco: 130 desde Gen 6
    expect(moveStats[57]!.power).toBe(95); // Surf: 90 desde Gen 6
    expect(moveStats[95]!.accuracy).toBe(60); // Hipnosis: 70 solo en Diamante y Perla
  });

  test('la tabla de tipos es la de Gen 4', () => {
    expect(EFFECTIVENESS).toHaveLength(17);
    expect(EFFECTIVENESS.every((row) => row.length === 17)).toBe(true);
    expect(effectiveness(4, [2, 9])).toBe(0); // Tierra contra Charizard
    expect(effectiveness(14, [15, 4])).toBe(4); // Hielo contra Garchomp
    expect(effectiveness(7, [8, 8])).toBe(0.5); // Fantasma contra Acero: neutro desde Gen 6
  });
});

describe('nota de combate', () => {
  test('sube con el ataque fuerte del propio tipo y con la especie', () => {
    const quakeChomp = battleScore(draft(445, [89, 33, 45, 39]));
    expect(quakeChomp).toBeGreaterThan(battleScore(draft(445, [57, 33, 45, 39])) + 0.3);
    expect(quakeChomp).toBeGreaterThan(battleScore(draft(27, [89, 33, 45, 39])) + 0.3);
  });

  test('es un número finito para todas las especies, también sin ataques', () => {
    for (const species of allSpecies) {
      expect(Number.isFinite(battleScore(draft(species, [45, 0, 0, 0]))), String(species)).toBe(true);
    }
  });
});

describe('nota de combate, lo aprendido de Showdown', () => {
  test('a igualdad de estadísticas, mejores tipos defensivos dan más nota', () => {
    // Levitación quita a Metagross su debilidad a Tierra: recibe menos y la nota sube.
    const metagross = draft(376, [33, 45, 39, 0]);
    expect(battleScore({ ...metagross, ability: 26 })).toBeGreaterThan(battleScore(metagross));
  });

  test('un fulminante cuenta como un ataque serio y no como casi nada', () => {
    expect(battleScore(draft(143, [12, 0, 0, 0]))).toBeGreaterThan(battleScore(draft(143, [33, 0, 0, 0])));
  });
});

describe('modo equilibrado', () => {
  const random = generatePasses(150, TAMED, 7);
  const balanced = generatePasses(150, BALANCED, 7);
  const scores = (passes: typeof random): number[] => passes.flatMap((p) => p.pokemon.map(battleScore));
  const strongShare = (passes: typeof random): number => {
    const moves = passes.flatMap((p) => p.pokemon.flatMap((pk) => pk.moves));
    return moves.filter((m) => moveStats[m]!.power >= 100).length / moves.length;
  };

  test('es reproducible con la misma semilla', () => {
    expect(generatePasses(10, BALANCED, 7)).toEqual(balanced.slice(0, 10));
  });

  test('casi nadie se dispara, cuando al azar pasa a menudo', () => {
    const over = (passes: typeof random): number => scores(passes).filter((s) => s > 0.2).length / (passes.length * 6);
    expect(over(random)).toBeGreaterThan(0.15);
    expect(over(balanced)).toBeLessThan(0.03);
  });

  test('no a costa de quitar los ataques fuertes', () => {
    expect(strongShare(balanced)).toBeGreaterThan(strongShare(random) * 0.9);
  });

  test('sigue respetando el resto de opciones', () => {
    for (const { pokemon } of generatePasses(60, { ...BALANCED, minLegendaries: 1, maxLegendaries: 2 }, 3)) {
      expect(new Set(pokemon.map((pk) => pk.species)).size).toBe(6);
      const specials = pokemon.filter((pk) => isSpecial(pk.species)).length;
      expect(specials).toBeGreaterThanOrEqual(1);
      expect(specials).toBeLessThanOrEqual(2);
      for (const move of pokemon.flatMap((pk) => pk.moves)) {
        expect(sleepMoves.has(move) && !unreliableSleepMoves.has(move)).toBe(false);
      }
    }
  });
});

describe('comparación de equipos', () => {
  const strong = [445, 149, 376, 248, 373, 150].map((s) => draft(s, [89, 53, 58, 85]));
  const weak = [10, 13, 129, 191, 265, 298].map((s) => draft(s, [33, 0, 0, 0]));

  test('un equipo claramente mejor gana casi siempre, en cualquiera de los dos lados', () => {
    expect(compareTeams(strong, weak).winRate).toBeGreaterThan(0.95);
    expect(compareTeams(weak, strong).winRate).toBeLessThan(0.05);
  });

  test('el porcentaje que se enseña es más prudente, simétrico y conserva el favorito', () => {
    expect(realisticWinRate(0.5)).toBeCloseTo(0.5);
    expect(realisticWinRate(0.9)).toBeCloseTo(0.76, 2);
    expect(realisticWinRate(0.9) + realisticWinRate(0.1)).toBeCloseTo(1);
    expect(realisticWinRate(1)).toBeLessThan(0.96);
    expect(realisticWinRate(1)).toBeGreaterThan(realisticWinRate(0.9));
  });

  test('un equipo contra sí mismo ronda el 50%', () => {
    expect(Math.abs(compareTeams(strong, strong, 400).winRate - 0.5)).toBeLessThan(0.1);
  });

  test('comparar dos veces da lo mismo, y un equipo sin ataques no cuelga', () => {
    expect(compareTeams(strong, weak)).toEqual(compareTeams(strong, weak));
    const harmless = [draft(132, [144, 0, 0, 0])];
    expect(compareTeams(harmless, harmless, 5).winRate).toBe(0.5);
  });
});

describe('modo por parejas', () => {
  const PAIRED: RandomOptions = { ...TAMED, balance: 'parejas' };
  const passes = generatePasses(13, PAIRED, 21);

  test('cada pase queda igualado con el siguiente, medido con otros combates', () => {
    for (let i = 0; i + 1 < passes.length; i += 2) {
      const { winRate } = compareTeams(passes[i]!.pokemon, passes[i + 1]!.pokemon, 300, 999);
      expect(winRate, `pareja ${i / 2 + 1}`).toBeGreaterThan(0.2);
      expect(winRate, `pareja ${i / 2 + 1}`).toBeLessThan(0.8);
    }
  });

  test('un número impar no pierde el último, y la semilla reproduce el lote', () => {
    expect(passes).toHaveLength(13);
    expect(generatePasses(4, PAIRED, 21)).toEqual(passes.slice(0, 4));
  });
});
