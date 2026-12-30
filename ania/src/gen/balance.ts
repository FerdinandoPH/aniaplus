/**
 * Cuánto pesa un Pokémon ya montado en un combate, para el modo "equilibrado".
 *
 * Lo que decide las partidas no es una especie fuerte ni un ataque fuerte por separado, sino que
 * coincidan: un Garchomp con Terremoto. Por eso se puntúa el conjunto y no se prohíbe nada; el
 * generador usa la nota para que los ataques buenos caigan más a menudo en quien los necesita.
 *
 * La nota es logarítmica: daño por turno, aguante (que pesa más) y algo de velocidad. Cero es
 * un Pokémon corriente, y cada 0,7 puntos equivalen a pegar el doble.
 */
import { allSpecies, getMoveType, getPersonal, moveStats, PBR_LEVEL } from '../data/index.ts';
import type { PokemonDraft } from './validate.ts';

/** Multiplicadores de Gen 4: `EFFECTIVENESS[ataque][defensa]`, en la numeración de `typeNames`. */
const N = 0.5;
export const EFFECTIVENESS: readonly (readonly number[])[] = [
  // Nor Luc Vol Ven Tie Roc Bic Fan Ace Fue Agu Pla Elé Psí Hie Dra Sin
  [1, 1, 1, 1, 1, N, 1, 0, N, 1, 1, 1, 1, 1, 1, 1, 1], // Normal
  [2, 1, N, N, 1, 2, N, 0, 2, 1, 1, 1, 1, N, 2, 1, 2], // Lucha
  [1, 2, 1, 1, 1, N, 2, 1, N, 1, 1, 2, N, 1, 1, 1, 1], // Volador
  [1, 1, 1, N, N, N, 1, N, 0, 1, 1, 2, 1, 1, 1, 1, 1], // Veneno
  [1, 1, 0, 2, 1, 2, N, 1, 2, 2, 1, N, 2, 1, 1, 1, 1], // Tierra
  [1, N, 2, 1, N, 1, 2, 1, N, 2, 1, 1, 1, 1, 2, 1, 1], // Roca
  [1, N, N, N, 1, 1, 1, N, N, N, 1, 2, 1, 2, 1, 1, 2], // Bicho
  [0, 1, 1, 1, 1, 1, 1, 2, N, 1, 1, 1, 1, 2, 1, 1, N], // Fantasma
  [1, 1, 1, 1, 1, 2, 1, 1, N, N, N, 1, N, 1, 2, 1, 1], // Acero
  [1, 1, 1, 1, 1, N, 2, 1, 2, N, N, 2, 1, 1, 2, N, 1], // Fuego
  [1, 1, 1, 1, 2, 2, 1, 1, 1, 2, N, N, 1, 1, 1, N, 1], // Agua
  [1, 1, N, N, 2, 2, N, 1, N, N, 2, N, 1, 1, 1, N, 1], // Planta
  [1, 1, 2, 1, 0, 1, 1, 1, 1, 1, 2, N, N, 1, 1, N, 1], // Eléctrico
  [1, 2, 1, 2, 1, 1, 1, 1, N, 1, 1, 1, 1, N, 1, 1, 0], // Psíquico
  [1, 1, 2, 1, 2, 1, 1, 1, N, N, N, 2, 1, 1, N, 2, 1], // Hielo
  [1, 1, 1, 1, 1, 1, 1, 1, N, 1, 1, 1, 1, 1, 1, 2, 1], // Dragón
  [1, N, 1, 1, 1, 1, 1, 2, N, 1, 1, 1, 1, 2, 1, 1, N], // Siniestro
];

export function effectiveness(attack: number, types: readonly number[]): number {
  return [...new Set(types)].reduce((total, type) => total * (EFFECTIVENESS[attack]?.[type] ?? 1), 1);
}

/** Lo que rinde de media un ataque de cada tipo contra las 493 especies. */
const coverage = EFFECTIVENESS.map((_, attack) =>
  allSpecies.reduce((sum, s) => sum + effectiveness(attack, getPersonal(s).types), 0) / allSpecies.length);

/** Potencia orientativa de los ataques cuyo daño depende de las circunstancias. */
const VARIABLE_POWER: Record<number, number> = {
  12: 200, 32: 200, 90: 200, 329: 200, // Fulminantes: un KO, y su 30% de precisión ya se cuenta aparte
  49: 25, 82: 45, 67: 60, 447: 60, 360: 55, 69: 60, 101: 60, 149: 50, 162: 70,
  68: 50, 243: 50, 368: 45, 117: 35, 175: 50, 179: 50, 216: 102, 217: 50, 218: 20,
  222: 70, 255: 10, 283: 30, 363: 40, 374: 35, 376: 45, 378: 70, 386: 65, 462: 70,
};

/** Ataques que rinden menos de lo que dice su potencia por sus condiciones. */
const CONDITIONAL: Record<number, number> = {
  138: 0.3, // Come Sueños: solo contra dormidos
  173: 0.15, // Ronquido: solo durmiendo
  252: 0.4, // Sorpresa: solo al salir
  264: 0.4, // Puño Certero: falla si le pegan antes
  387: 0.15, // Última Baza: solo tras gastar los demás
  248: 0.5, 353: 0.6, // Premonición y Deseo Oculto: llegan dos turnos tarde
  284: 0.7, 323: 0.7, // Estallido y Salpicar: pierden fuerza con los PS
};

/** Potencia útil por turno, sin contar todavía quién lo usa ni contra quién. */
export function movePower(move: number): number {
  const info = moveStats[move];
  if (!info || info.category === 'status') return 0;
  return (VARIABLE_POWER[move] ?? info.power * (info.hits ?? 1)) * (CONDITIONAL[move] ?? 1);
}

/** Subidas propias que arrancan un barrido, y cuánto multiplican la amenaza. */
const SETUP: Record<number, number> = {
  14: 1.35, 349: 1.35, 417: 1.35, 294: 1.35, 347: 1.3, 187: 1.25, // Danza Espada, D. Dragón, Maquinación, Ráfaga, Paz Mental, Tambor
  339: 1.2, 397: 1.15, 97: 1.15, 74: 1.1, 336: 1.1, // Corpulencia, Pulimento, Agilidad, Desarrollo, Aullido
};

const NATURE_ORDER = ['atk', 'def', 'spe', 'spa', 'spd'] as const;
export type Stats = Record<'hp' | 'atk' | 'def' | 'spe' | 'spa' | 'spd', number>;

/** Estadísticas reales al nivel de PBR, con IV, EV y naturaleza. */
export function realStats(pk: PokemonDraft): Stats {
  const [hp, atk, def, spe, spa, spd] = getPersonal(pk.species, pk.form).stats as [number, number, number, number, number, number];
  const base: Stats = { hp, atk, def, spe, spa, spd };
  const raw = (key: keyof Stats): number =>
    Math.floor(((2 * base[key] + pk.ivs[key] + Math.floor(pk.evs[key] / 4)) * PBR_LEVEL) / 100);
  const stats = { hp: raw('hp') + PBR_LEVEL + 10 } as Stats;
  if (hp === 1) stats.hp = 1; // Shedinja
  const nature = pk.nature ?? 0;
  const up = Math.floor(nature / 5);
  const down = nature % 5;
  NATURE_ORDER.forEach((key, i) => {
    const mod = up === down ? 1 : i === up ? 1.1 : i === down ? 0.9 : 1;
    stats[key] = Math.floor((raw(key) + 5) * mod);
  });
  return stats;
}

/** Multiplicador de habilidad y objeto para un ataque: solo lo que cambia de verdad el daño. */
export function attackModifier(pk: PokemonDraft, move: number): number {
  const physical = moveStats[move]?.category === 'physical';
  let mod = 1;
  if (physical && (pk.ability === 37 || pk.ability === 74)) mod *= 2; // Potencia, Energía Pura
  if (physical && pk.ability === 55) mod *= 1.2; // Entusiasmo: +50% y menos precisión
  if (pk.ability === 101 && movePower(move) <= 60) mod *= 1.5; // Experto
  if (pk.ability === 54) mod *= 0.5; // Ausente
  if (pk.heldItem === (physical ? 220 : 297)) mod *= 1.4; // Cinta y Gafas Elección
  if (pk.heldItem === 270) mod *= 1.1; // Vidasfera: +30%, pero los PS que cuesta se notan
  if (pk.heldItem === 236 && pk.species === 25) mod *= 2; // Bola Luminosa
  if (physical && pk.heldItem === 258 && (pk.species === 104 || pk.species === 105)) mod *= 2; // Hueso Grueso
  if (getPersonal(pk.species, pk.form).types.includes(getMoveType(move))) {
    mod *= pk.ability === 91 ? 2 : 1.5; // STAB, con o sin Adaptable
  }
  return mod;
}

/** Amenaza de un ataque en manos de este Pokémon, en dobles. */
function moveThreat(pk: PokemonDraft, stats: Stats, move: number): number {
  const info = moveStats[move];
  const power = movePower(move);
  if (!info || power === 0) return 0;
  let threat = power * (info.accuracy / 100) * attackModifier(pk, move) * (coverage[getMoveType(move)] ?? 1);
  threat *= info.category === 'physical' ? stats.atk : stats.spa;
  // En dobles pega a los dos con el 75%; si alcanza también al compañero no sale siempre a cuenta.
  if (info.spread === 'foes') threat *= 1.4;
  if (info.spread === 'all') threat *= 1.2;
  if (info.recharge || info.charge) threat *= 0.55;
  if (info.selfDrop) threat *= 0.8;
  if (info.selfDestruct) threat *= 0.45;
  return threat;
}

/** Referencias para que un Pokémon corriente ronde el cero. */
const TYPICAL_THREAT = 12000;
const TYPICAL_BULK = 18000;
const TYPICAL_SPEED = 95;

/** Lo que recibe de media de un ataque cualquiera, por sus tipos y las habilidades que anulan uno. */
const IMMUNITY: Record<number, number> = { 26: 4, 18: 9, 11: 10, 87: 10, 10: 12, 78: 12 };
function vulnerability(pk: PokemonDraft): number {
  const { types } = getPersonal(pk.species, pk.form);
  const taken = EFFECTIVENESS.map((_, attack) => (IMMUNITY[pk.ability] === attack ? 0 : effectiveness(attack, types)));
  return taken.reduce((a, b) => a + b, 0) / taken.length;
}

/**
 * Lo peligroso que es un Pokémon ya montado; 0 es uno corriente.
 *
 * Los pesos salen de comparar esta nota con los KO de unas 390.000 partidas dobles jugadas en el
 * simulador de Pokémon Showdown: aguantar cuenta más que pegar, porque barre quien no cae.
 */
export function battleScore(pk: PokemonDraft): number {
  const stats = realStats(pk);
  const threats = [...new Set(pk.moves)].map((m) => moveThreat(pk, stats, m)).sort((a, b) => b - a);
  // Se juega sobre todo con el mejor ataque; el segundo cuenta por cobertura.
  let threat = 0.75 * (threats[0] ?? 0) + 0.25 * (threats[1] ?? 0);
  threat *= Math.max(1, ...pk.moves.map((m) => SETUP[m] ?? 1));
  // Sin nada que pegue sigue haciendo algo: estados, apoyo, aguantar.
  threat = Math.max(threat, TYPICAL_THREAT * 0.2);

  let bulk = stats.hp * Math.sqrt(stats.def * stats.spd);
  bulk /= vulnerability(pk);
  if (pk.ability === 25) bulk *= 2.5; // Superguarda
  if (pk.species === 292) bulk = TYPICAL_BULK * (pk.ability === 25 ? 0.7 : 0.15); // Shedinja: un PS

  const speed = stats.spe * (pk.heldItem === 287 ? 1.5 : 1); // Pañuelo Elección
  return Math.log(threat / TYPICAL_THREAT) + 1.5 * Math.log(bulk / TYPICAL_BULK) + 0.5 * Math.log(speed / TYPICAL_SPEED);
}
