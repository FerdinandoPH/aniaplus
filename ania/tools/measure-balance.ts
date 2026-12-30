/**
 * Mide cuánto se desequilibran los pases sorteados: `npm run balance`.
 *
 * Usa el simulador de `src/gen/battle.ts`, con sus mismos límites: no predice quién gana de
 * verdad; sirve para comparar generadores entre sí y ver con qué frecuencia un solo Pokémon se
 * lleva por delante a medio equipo.
 */
import { speciesNames } from '../src/data/index.ts';
import { battleScore, movePower } from '../src/gen/balance.ts';
import { battle, type Fighter, fighter } from '../src/gen/battle.ts';
import { DEFAULT_OPTIONS, generatePasses, type RandomOptions } from '../src/gen/random.ts';
import { Rng } from '../src/gen/rng.ts';

const correlation = (xs: number[], ys: number[]): number => {
  const mean = (v: number[]): number => v.reduce((a, b) => a + b, 0) / v.length;
  const mx = mean(xs), my = mean(ys);
  let xy = 0, xx = 0, yy = 0;
  xs.forEach((x, i) => { const y = ys[i]!; xy += (x - mx) * (y - my); xx += (x - mx) ** 2; yy += (y - my) ** 2; });
  return xy / Math.sqrt(xx * yy);
};

function measure(label: string, options: RandomOptions, matches = 600, repeats = 10): void {
  const rng = new Rng(2024);
  let sweeps = 0, crushing = 0, oneSided = 0, strong = 0, moves = 0;
  const scores: number[] = [], kos: number[] = [], sweepers = new Map<string, number>();
  const distinct = new Set<number>();
  const all = generatePasses(matches * 2, options, 2024);
  for (let m = 0; m < matches; m++) {
    const passes = [all[m * 2]!, all[m * 2 + 1]!];
    for (const pk of passes.flatMap((p) => p.pokemon)) for (const move of pk.moves) {
      moves++; distinct.add(move); if (movePower(move) >= 100) strong++;
    }
    const total = new Array<number>(12).fill(0);
    let wins = 0;
    let last: Fighter[] = [];
    for (let r = 0; r < repeats; r++) {
      // Orden de salida distinto en cada repetición, para no medir quién iba primero.
      const teams = passes.map((p) => p.pokemon.map(fighter)) as [Fighter[], Fighter[]];
      const result = battle(rng, [rng.shuffle(teams[0]), rng.shuffle(teams[1])]);
      last = teams.flat();
      if (result.winner === 0) wins++;
      if (result.left >= 4) crushing++;
      const top = Math.max(...last.map((f) => f.kos));
      if (top >= 4) {
        sweeps++;
        const name = speciesNames('es')[last.find((f) => f.kos === top)!.pk.species]!;
        sweepers.set(name, (sweepers.get(name) ?? 0) + 1);
      }
      last.forEach((f, i) => { total[i]! += f.kos; });
    }
    if (wins <= repeats * 0.1 || wins >= repeats * 0.9) oneSided++;
    last.forEach((f, i) => { scores.push(battleScore(f.pk)); kos.push(total[i]! / repeats); });
  }
  const n = matches * repeats;
  const pct = (x: number): string => `${(100 * x).toFixed(1)}%`;
  const sorted = [...scores].sort((a, b) => a - b);
  const q = (p: number): string => sorted[Math.floor(p * (sorted.length - 1))]!.toFixed(2);
  console.log(`\n${label}
  un Pokémon tumba a 4 o más       ${pct(sweeps / n)}
  el ganador acaba con 4+ en pie   ${pct(crushing / n)}
  emparejamiento decidido (90/10)  ${pct(oneSided / matches)}
  ataques de potencia 100+         ${pct(strong / moves)} de los movimientos
  movimientos distintos vistos     ${distinct.size}
  nota p5/p25/p50/p75/p95          ${[0.05, 0.25, 0.5, 0.75, 0.95].map(q).join(' / ')}
  correlación nota-KO              ${correlation(scores, kos).toFixed(2)}
  quien más barre                  ${[...sweepers].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([s]) => s).join(', ')}`);
}

/** Configuración con la que se juega de verdad y para la que se afinó el modo. */
const TAMED: RandomOptions = {
  ...DEFAULT_OPTIONS, moves: 'todo-vale', damaging: 'dos', sameTypeMove: true, sleep: 'poco-fiables',
  ivs: 'perfectos', evs: 'equitativos', ability: 'aleatoria', item: 'aleatorio-util',
};
const CASES: Record<string, [string, RandomOptions]> = {
  azar: ['Todo vale, sin equilibrar', TAMED],
  equilibrado: ['Todo vale, por Pokémon', { ...TAMED, balance: 'pokemon' }],
  parejas: ['Todo vale, por Pokémon y por parejas', { ...TAMED, balance: 'parejas' }],
  'legal-azar': ['Legales, sin equilibrar', { ...TAMED, moves: 'legales' }],
  'legal-equilibrado': ['Legales, por Pokémon', { ...TAMED, moves: 'legales', balance: 'pokemon' }],
};
// Con un nombre se mide solo ese caso, para poder lanzarlos en paralelo.
for (const key of process.argv[2] ? [process.argv[2]] : ['azar', 'equilibrado', 'parejas']) {
  const chosen = CASES[key];
  if (!chosen) throw new Error(`Caso desconocido: ${key}. Hay: ${Object.keys(CASES).join(', ')}`);
  // Emparejar cuesta mucho más que sortear, y con 200 parejas ya se ve el efecto.
  measure(...chosen, key === 'parejas' ? 200 : 600);
}
