/**
 * Simulador mínimo de combates dobles de 6 contra 6, para saber si dos equipos están igualados.
 *
 * Solo sabe de daño: fórmula de Gen 4, tipos, STAB, precisión, prioridad y ataques a varios. No
 * hay estados, subidas, críticos ni cambios voluntarios, así que es una estimación y no un
 * pronóstico; por eso la interfaz lo avisa cuando enseña el resultado.
 */
import { getMoveType, getPersonal, moveStats } from '../data/index.ts';
import { attackModifier, effectiveness, movePower, realStats, type Stats } from './balance.ts';
import { Rng } from './rng.ts';
import type { PokemonDraft } from './validate.ts';

export interface Fighter {
  pk: PokemonDraft; stats: Stats; types: number[]; hp: number; kos: number;
  resting: boolean; drop: number;
}
export const fighter = (pk: PokemonDraft): Fighter => {
  const stats = realStats(pk);
  return {
    pk, stats, types: getPersonal(pk.species, pk.form).types, hp: stats.hp, kos: 0,
    resting: false, drop: 1,
  };
};

function damage(a: Fighter, d: Fighter, move: number, spread: boolean): number {
  const info = moveStats[move]!;
  const type = getMoveType(move);
  const eff = effectiveness(type, d.types);
  if (eff === 0 || (type === 4 && d.pk.ability === 26)) return 0; // Levitación
  if (d.pk.ability === 25 && eff <= 1) return 0; // Superguarda
  const physical = info.category === 'physical';
  const atk = physical ? a.stats.atk : a.stats.spa;
  const def = (physical ? d.stats.def : d.stats.spd) * (info.selfDestruct ? 0.5 : 1);
  const base = Math.floor((22 * movePower(move) * atk) / def / 50) + 2;
  return base * attackModifier(a.pk, move) * eff * a.drop * (spread ? 0.75 : 1);
}

interface Action { user: Fighter; move: number; target: Fighter; }

function choose(user: Fighter, foes: Fighter[], ally?: Fighter): Action | null {
  let best: Action | null = null;
  let bestValue = 0;
  for (const move of user.pk.moves) {
    const info = moveStats[move];
    if (!info || info.category === 'status') continue;
    for (const target of foes) {
      const victims = info.spread ? foes : [target];
      const gain = (f: Fighter): number => Math.min(1, damage(user, f, move, !!info.spread) / f.hp);
      let value = victims.reduce((sum, f) => sum + gain(f), 0);
      if (info.spread === 'all' && ally) value -= gain(ally);
      if (info.selfDestruct) value -= user.hp / user.stats.hp;
      if (info.recharge || info.charge) value *= 0.55;
      value *= info.accuracy / 100;
      if (value > bestValue) { bestValue = value; best = { user, move, target }; }
    }
  }
  return best;
}

/** Un combate entero. Con `winner` a -1 nadie podía hacer daño a nadie. */
export function battle(rng: Rng, teams: [Fighter[], Fighter[]]): { winner: number; left: number } {
  const alive = (i: number): Fighter[] => teams[i]!.filter((f) => f.hp > 0);
  for (let turn = 0; turn < 100; turn++) {
    const field = [alive(0).slice(0, 2), alive(1).slice(0, 2)];
    const actions = [0, 1].flatMap((side) => field[side]!.flatMap((user) => {
      if (user.resting) { user.resting = false; return []; }
      const action = choose(user, field[1 - side]!, field[side]!.find((f) => f !== user));
      return action ? [{ ...action, side, tie: rng.next() }] : [];
    }));
    actions.sort((a, b) =>
      (moveStats[b.move]!.priority ?? 0) - (moveStats[a.move]!.priority ?? 0)
      || b.user.stats.spe - a.user.stats.spe || a.tie - b.tie);
    for (const { user, move, target, side } of actions) {
      if (user.hp <= 0) continue;
      const info = moveStats[move]!;
      if (info.recharge || info.charge) user.resting = true;
      const foes = field[1 - side]!.filter((f) => f.hp > 0);
      const single = target.hp > 0 ? target : foes[0];
      const victims = info.spread ? [...foes, ...(info.spread === 'all' ? field[side]!.filter((f) => f !== user && f.hp > 0) : [])]
        : single ? [single] : [];
      for (const victim of victims) {
        if (!rng.chance(info.accuracy / 100)) continue;
        victim.hp -= damage(user, victim, move, victims.length > 1) * (0.85 + rng.int(16) / 100);
        if (victim.hp <= 0 && teams[1 - side]!.includes(victim)) user.kos++;
      }
      if (info.selfDestruct) user.hp = 0;
      if (info.selfDrop) user.drop *= 0.67;
    }
    const left = [alive(0).length, alive(1).length] as const;
    if (left[0] === 0 || left[1] === 0) return { winner: left[0] > 0 ? 0 : 1, left: Math.max(...left) };
  }
  return { winner: -1, left: 0 };
}

/**
 * Pasa el resultado de este simulador a una probabilidad creíble.
 *
 * Al jugar los mismos cruces en el simulador de Pokémon Showdown, con todas las reglas, el
 * favorito gana bastante menos de lo que sale aquí: un 90% se queda en torno al 76%. La pendiente
 * está ajustada con unas 20.000 de esas partidas.
 */
export function realisticWinRate(winRate: number): number {
  const p = Math.min(0.995, Math.max(0.005, winRate));
  return 1 / (1 + ((1 - p) / p) ** 0.53);
}

export interface Matchup {
  /** Parte de los combates que gana el primer equipo, de 0 a 1. Los empates cuentan medio.
   *  Exagera al favorito: para enseñarlo, pásalo por `realisticWinRate`. */
  winRate: number;
  /** Por equipo, la posición de quien más rivales tumba y cuántos de media por combate. */
  threats: [Threat, Threat];
}
export interface Threat { index: number; kos: number; }

/**
 * Enfrenta dos equipos `battles` veces, cada una con un orden de salida al azar.
 *
 * La semilla es fija para que comparar dos veces los mismos pases dé siempre lo mismo.
 */
export function compareTeams(
  a: readonly PokemonDraft[], b: readonly PokemonDraft[], battles = 200, seed = 1,
): Matchup {
  const rng = new Rng(seed);
  // Las estadísticas no cambian entre combates: se calculan una vez y se copia el luchador.
  const fresh = [a.map(fighter), b.map(fighter)] as const;
  const kos = [a.map(() => 0), b.map(() => 0)] as const;
  let wins = 0;
  for (let i = 0; i < battles; i++) {
    const teams: [Fighter[], Fighter[]] = [
      fresh[0].map((f) => ({ ...f })), fresh[1].map((f) => ({ ...f })),
    ];
    const { winner } = battle(rng, [rng.shuffle(teams[0]), rng.shuffle(teams[1])]);
    wins += winner === 0 ? 1 : winner === 1 ? 0 : 0.5;
    teams.forEach((team, side) => team.forEach((f, j) => { kos[side]![j]! += f.kos; }));
  }
  const threat = (list: readonly number[]): Threat => {
    const top = Math.max(...list);
    return { index: list.indexOf(top), kos: top / battles };
  };
  return { winRate: wins / battles, threats: [threat(kos[0]), threat(kos[1])] };
}
