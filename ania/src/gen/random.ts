/**
 * Generación aleatoria de Pokémon y de pases completos.
 *
 * Las opciones son las del enunciado del proyecto: siempre nivel 50, cuatro movimientos y al
 * menos uno o dos que hagan daño (salvo Ditto y compañía), con distintos grados de legalidad.
 */
import {
  allSpecies,
  finalFormSpecies,
  getMoveType,
  getPersonal,
  heldItems,
  isDamagingMove,
  isFinalForm,
  isSpecial,
  type Lang,
  moveNames,
  needsDamagingMove,
  PBR_LEVEL,
  selectableMoves,
  sleepMoves,
  specialSpecies,
  unreliableSleepMoves,
} from '../data/index.ts';
import { battleScore } from './balance.ts';
import { compareTeams } from './battle.ts';
import { getEncounterMoves, getLegalMovepool } from './learn.ts';
import { Rng } from './rng.ts';
import { EV_SINGLE_MAX, EV_TOTAL_MAX, type PokemonDraft } from './validate.ts';

export type MoveMode = 'recomendados' | 'legales' | 'todo-vale';
/** Cuántos movimientos que hagan daño se garantizan al sortear el conjunto. */
export type DamagingMode = 'uno' | 'dos';
export type IvMode = 'perfectos' | 'aleatorios';
export type EvMode = 'aleatorios' | 'equitativos';
export type AbilityMode = 'legal' | 'aleatoria';
export type ItemMode = 'ninguno' | 'aleatorio' | 'aleatorio-util';
/** Cuánto sueño se le tolera a un equipo sorteado. */
export type SleepMode = 'sin-restriccion' | 'poco-fiables' | 'ninguno';

/** Qué se iguala: nada, cada Pokémon por su cuenta, o además los pases de dos en dos. */
export type BalanceMode = 'ninguno' | 'pokemon' | 'parejas';

/** Los seis Pokémon de un pase: también el tope de legendarios que se puede pedir. */
export const TEAM_SIZE = 6;

/**
 * Objetos con utilidad real en combate en la era Gen 4 / PBR, para el modo "aleatorio, pero
 * útil": `heldItems` deja pasar cualquier objeto legal de equipar, incluyendo Poké Balls,
 * pociones, correo, bayas curativas fuera de combate, etc., que nunca hacen nada en batalla.
 * Se cruza con `heldItems` al definirse por si esa lista cambiara en el futuro.
 */
const USEFUL_HELD_ITEM_IDS: number[] = [
  // Objetos de combate genéricos
  213, // Polvo Brillo (Bright Powder)
  214, // Hierba Blanca (White Herb)
  217, // Garra Rápida (Quick Claw)
  219, // Hierba Mental (Mental Herb)
  220, // Cinta Elección (Choice Band)
  221, // Roca del Rey (King's Rock)
  228, // Bola de Humo (Smoke Ball)
  230, // Cinta Aguante (Focus Band)
  234, // Restos (Leftovers)
  253, // Cascabel Concha (Shell Bell)
  265, // Lupa (Wide Lens)
  266, // Cinta Fuerte (Muscle Band)
  267, // Gafas Especiales (Wise Glasses)
  268, // Cinturón de Experto (Expert Belt)
  269, // Refleluz (Light Clay)
  270, // Vidasfera (Life Orb)
  271, // Hierba Única (Power Herb)
  272, // Toxisfera (Toxic Orb)
  273, // Llamasfera (Flame Orb)
  275, // Banda Aguante (Focus Sash)
  277, // Metrónomo (Metronome)
  278, // Bola Férrea (Iron Ball)
  280, // Lazo Destino (Destiny Knot)
  281, // Lodo Negro (Black Sludge)
  287, // Pañuelo Elección (Choice Scarf)
  296, // Raíz Grande (Big Root)
  297, // Gafas Elección (Choice Specs)
  // Orbes y objetos de especie
  112, // Griseosfera (Griseous Orb)
  135, // Diamansfera (Adamant Orb)
  136, // Lustresfera (Lustrous Orb)
  225, // Rocío Bondad (Soul Dew)
  236, // Bola Luminosa (Light Ball)
  257, // Polvo Metálico (Metal Powder)
  258, // Hueso Grueso (Thick Club)
  259, // Puerro (Leek)
  // Tablas de tipo (las 16)
  298, 299, 300, 301, 302, 303, 304, 305, 306, 307, 308, 309, 310, 311, 312, 313,
  // Potenciadores de tipo clásicos (+20%)
  222, // Polvo Plata (Silver Powder)
  237, // Arena Fina (Soft Sand)
  238, // Piedra Dura (Hard Stone)
  239, // Semilla Milagro (Miracle Seed)
  240, // Gafas de Sol (Black Glasses)
  241, // Cinturón Negro (Black Belt)
  242, // Imán (Magnet)
  243, // Agua Mística (Mystic Water)
  244, // Pico Afilado (Sharp Beak)
  245, // Flecha Venenosa (Poison Barb)
  246, // Hielo Perpetuo (Never-Melt Ice)
  247, // Hechizo (Spell Tag)
  248, // Cuchara Torcida (Twisted Spoon)
  249, // Carbón (Charcoal)
  250, // Colmillo de Dragón (Dragon Fang)
  251, // Pañuelo de Seda (Silk Scarf)
  // Bayas curativas de estado, activas en combate
  149, 150, 151, 152, 153, 154, // Zreza/Atania/Meloc/Safre/Perasi/Zanama (Cheri/Chesto/Pecha/Rawst/Aspear/Leppa)
  155, // Aranja (Oran)
  157, // Ziuela (Lum)
  158, // Zidra (Sitrus)
  // Bayas de resistencia de tipo (reducen daño supereficaz)
  184, 185, 186, 187, 188, 189, 190, 191, 192, 193, 194, 195, 196, 197, 198, 199, 200,
  // Bayas que se activan con HP bajo (potencian stat, prioridad, etc.)
  201, 202, 203, 204, 205, 206, 207, 208, 209, 210, 211, 212,
];

/** Pool para el modo "aleatorio, pero útil": intersección con lo legal de equipar en esta app. */
export const usefulHeldItems: number[] = USEFUL_HELD_ITEM_IDS.filter((id) => heldItems.includes(id));

/**
 * Ataques con 100 o más de potencia base en Gen 4. Se deja fuera lo que solo llega a esa cifra en
 * condiciones concretas (Retribución con máxima amistad, Estallido a PS llenos, Giro Bola contra
 * un rival lento...): la potencia base fija es lo que hace que un movimiento sea de los fuertes
 * "de serie", sin depender de que el resto del equipo o el azar acompañen.
 */
const POWERFUL_ATTACKS = [
  25, 26, 38, 56, 59, 63, 87, 89, 120, 121, 126, 130, 136, 138, 143, 153, 177, 192, 221, 223, 224,
  231, 238, 257, 264, 276, 308, 309, 315, 338, 344, 370, 387, 394, 407, 411, 413, 416, 434, 437,
  438, 439, 441, 444, 449, 452, 457, 459, 460, 465, 467, 353,
];

/**
 * Movimientos que suben mucho una estadística propia (normalmente dos rangos de golpe, o el
 * máximo de un tirón como Tambor): la clase de movimiento que un equipo competitivo real usa
 * para arrancar una barrida, no para ir tanteando poco a poco.
 */
const SHARP_STAT_BOOSTS = [14, 97, 107, 112, 133, 151, 187, 334, 347, 349, 367, 397, 417];

/** Movimientos exclusivos, o casi, de un legendario o mítico concreto. */
const LEGENDARY_SIGNATURE_MOVES = [177, 221, 296, 353, 449, 459, 460, 464, 465, 467];

/**
 * Movimientos de estado de primer nivel: Protección/Detección y compañía, pantallas, campos de
 * entrada, estados alterados de calidad (Tóxico, Onda Trueno, Fuego Fatuo), apoyo de equipo
 * (Relevo, Refuerzo, Canto Mortal...) y curación de la mitad de los PS o más.
 */
const PREMIUM_STATUS_MOVES = [
  164, 182, 197, 203, 191, 390, 446, 113, 115, 219, 92, 86, 261, 226, 269, 227, 271, 262, 194, 195,
  266, 270, 433, 215, 105, 156, 208, 234, 235, 236, 303, 456, 273,
];

/**
 * Saco "chetado" para el 15% de Pokémon con peores estadísticas que se sortean con la peor
 * suerte: ataques de los más fuertes del juego, subidas de estadística de las buenas, movimientos
 * de firma de legendarios y estado de calidad. No hay datos de potencia ni de categoría en este
 * proyecto —solo tipo y si un movimiento hace daño o no—, así que las cuatro listas de arriba son
 * curadas a mano en vez de calculadas; se cruzan con `selectableMoves` por si acaso.
 */
export const cheatedMoves: number[] = [...new Set([
  ...POWERFUL_ATTACKS,
  ...SHARP_STAT_BOOSTS,
  ...LEGENDARY_SIGNATURE_MOVES,
  ...PREMIUM_STATUS_MOVES,
])].filter((m) => selectableMoves.includes(m));

/** Suma de las seis estadísticas base: el BST con el que se mide "las peores estadísticas". */
function baseStatTotal(species: number): number {
  return getPersonal(species).stats.reduce((total, stat) => total + stat, 0);
}

/**
 * El 10% de especies con peor BST de un saco de especies, de menor a mayor.
 *
 * Es un percentil sobre el propio saco y no un umbral de BST fijo: así, si "solo últimas fases"
 * está activo, el 10% se calcula sobre las últimas fases (que el enunciado pide excluir),
 * y no sobre las 493 especies completas.
 */
function worstStatsSpecies(pool: readonly number[]): Set<number> {
  const sorted = [...pool].sort((a, b) => baseStatTotal(a) - baseStatTotal(b));
  const count = Math.max(1, Math.ceil(sorted.length * 0.1));
  return new Set(sorted.slice(0, count));
}

export const worstStatsAllSpecies = worstStatsSpecies(allSpecies);
export const worstStatsFinalForms = worstStatsSpecies(finalFormSpecies);

export interface RandomOptions {
  moves: MoveMode;
  /**
   * Mínimo de movimientos ofensivos cuando los movimientos se sortean. Con uno solo, un Pokémon
   * puede acabar con tres movimientos de apoyo y un único ataque; con dos, el equipo pega más y
   * los combates se resuelven, a cambio de menos variedad. No afecta al modo "recomendados", que
   * copia lo que el Pokémon sabría de verdad a nivel 50.
   */
  damaging: DamagingMode;
  /**
   * Garantiza un movimiento de uno de los tipos del Pokémon. Solo tiene efecto con "todo vale":
   * ahí los cuatro salen del saco entero de Gen 4 y lo normal es que ninguno sea suyo, mientras
   * que un movepool legal ya tira por sí solo hacia los tipos de la especie.
   */
  sameTypeMove: boolean;
  /**
   * Hasta dónde se permiten los movimientos que duermen al rival. Con "poco fiables" solo
   * sobreviven los de 55 de precisión —Canto y Silbato— más Brecha Negra, que se deja pasar por
   * ser la seña de Darkrai; con "ninguno" no queda ninguno. Descanso nunca entra: ahí el que se
   * duerme es el propio Pokémon y el movimiento es de curación.
   *
   * No afecta al modo "recomendados", que copia el set que el juego pondría a nivel 50.
   */
  sleep: SleepMode;
  ivs: IvMode;
  /**
   * Los EV siempre suman 510: la duda es cómo. Aleatorios da Pokémon especializados al azar;
   * equitativos reparte 85 por estadística, que es lo neutral cuando lo que se quiere comparar
   * son las especies y no el reparto.
   */
  evs: EvMode;
  ability: AbilityMode;
  item: ItemMode;
  /**
   * Cuántos legendarios, sublegendarios o míticos lleva el pase. El mínimo se coloca antes de
   * rellenar el equipo y el máximo saca a los especiales del saco en cuanto se alcanza, así que
   * 0 y 6 son "que salga lo que salga".
   */
  minLegendaries: number;
  maxLegendaries: number;
  /**
   * Sortea solo últimas fases. No excluye a los Pokémon sin línea evolutiva: la pregunta es si le
   * queda algo por delante, así que Tauros o Mew entran igual que Charizard. A nivel 50, una fase
   * intermedia solo es un equipo peor.
   */
  onlyFinalForms: boolean;
  /**
   * Con `pokemon` se reparten los movimientos según quién los lleva, para que ninguno barra él
   * solo: a los fuertes les tocan conjuntos más modestos y a los flojos mejores. No quita nada del
   * saco. Con los movimientos recomendados, que son fijos, solo puede cambiar especies.
   *
   * `parejas` añade que el pase 1 quede igualado con el 2, el 3 con el 4, etc. No hay un modo de
   * solo parejas porque no evita los barridos: iguala quién gana, pero no que lo decida uno solo.
   */
  balance: BalanceMode;
  /** Oculta el contenido hasta que se transfiera a la Wii. */
  secret: boolean;
  /**
   * Caos de nombre: un único mote para **todos** los Pokémon del lote, aunque sean de pases
   * distintos. Es cosa del momento de construir el BK4, no del sorteo del equipo, así que vive
   * aquí solo para viajar con el resto de opciones del formulario.
   */
  chaosName: boolean;
  /** Mote del caos. Vacío significa "pide una palabra al azar al diccionario". */
  chaosNameText: string;
}

export const DEFAULT_OPTIONS: RandomOptions = {
  moves: 'recomendados',
  damaging: 'uno',
  sameTypeMove: false,
  sleep: 'sin-restriccion',
  ivs: 'perfectos',
  evs: 'aleatorios',
  ability: 'legal',
  item: 'ninguno',
  minLegendaries: 0,
  maxLegendaries: TEAM_SIZE,
  onlyFinalForms: false,
  balance: 'ninguno',
  secret: false,
  chaosName: false,
  chaosNameText: '',
};

const STAT_KEYS = ['hp', 'atk', 'def', 'spe', 'spa', 'spd'] as const;

/**
 * EV aleatorios que suman **exactamente** 510, con el tope de 255 por estadística.
 *
 * La clave es reservar sitio para lo que queda por repartir: al sortear cada estadística, el
 * mínimo es lo que las restantes no pueden absorber (nunca pasan de 255 cada una) y el máximo es
 * lo que queda. Así la última siempre puede cerrar el total y nadie se queda con EV sin gastar.
 */
function randomEvs(rng: Rng): PokemonDraft['evs'] {
  const evs = { hp: 0, atk: 0, def: 0, spe: 0, spa: 0, spd: 0 };
  let remaining = EV_TOTAL_MAX;
  // Reparto en orden aleatorio para no favorecer siempre a las mismas estadísticas.
  const order = rng.shuffle(STAT_KEYS);
  order.forEach((key, i) => {
    const left = order.length - i - 1;
    const min = Math.max(0, remaining - left * EV_SINGLE_MAX);
    const max = Math.min(EV_SINGLE_MAX, remaining);
    const value = min + rng.int(max - min + 1);
    evs[key] = value;
    remaining -= value;
  });
  return evs;
}

/** Reparto plano: 85 en cada estadística, que son los 510 justos. */
function evenEvs(): PokemonDraft['evs'] {
  const each = EV_TOTAL_MAX / STAT_KEYS.length;
  return Object.fromEntries(STAT_KEYS.map((k) => [k, each])) as PokemonDraft['evs'];
}

function randomIvs(rng: Rng, mode: IvMode): PokemonDraft['ivs'] {
  if (mode === 'perfectos') return { hp: 31, atk: 31, def: 31, spe: 31, spa: 31, spd: 31 };
  return Object.fromEntries(STAT_KEYS.map((k) => [k, rng.int(32)])) as PokemonDraft['ivs'];
}

/**
 * Sustituye movimientos ya elegidos hasta llegar al mínimo de ofensivos pedido.
 *
 * Se pisan siempre huecos o movimientos que no hacen daño, nunca uno ofensivo ya colocado, y no se
 * repite ninguno. Si el movepool no da para tanto —hay pre-evoluciones con un solo ataque, o con
 * ninguno—, se llega hasta donde se pueda: es mejor un equipo pobre que un generador que falla.
 */
function ensureDamaging(rng: Rng, chosen: number[], pool: readonly number[], min: number): void {
  const available = pool.filter((m) => isDamagingMove(m) && !chosen.includes(m));
  const slots = rng.shuffle(chosen.map((_, i) => i).filter((i) => !isDamagingMove(chosen[i]!)));

  let count = chosen.filter(isDamagingMove).length;
  while (count < min && slots.length > 0 && available.length > 0) {
    chosen[slots.pop()!] = available.splice(rng.int(available.length), 1)[0]!;
    count++;
  }
}

/**
 * Mete un movimiento de uno de los tipos del Pokémon, si no lo hay ya.
 *
 * Lo que se garantiza es un movimiento de su tipo **que haga daño**: llevar un Malicioso porque la
 * especie es de tipo Normal cumple la letra de la regla y no sirve de nada, así que un movimiento
 * de estado suyo no da la regla por satisfecha. Solo si en el saco no hay ningún ataque de sus
 * tipos se acepta uno de estado, y si tampoco lo hay el equipo se queda como esté.
 *
 * La víctima es un hueco que no haga daño, para no bajar el número de ataques que `ensureDamaging`
 * acaba de asegurar; solo si el candidato también pega se acepta pisar un ataque.
 */
function ensureSameType(rng: Rng, chosen: number[], pool: readonly number[], types: readonly number[]): void {
  const isOwnType = (move: number): boolean => move > 0 && types.includes(getMoveType(move));
  if (chosen.some((m) => isOwnType(m) && isDamagingMove(m))) return;

  const candidates = pool.filter((m) => isOwnType(m) && !chosen.includes(m));
  const offensive = candidates.filter(isDamagingMove);
  // Sin ataques de sus tipos disponibles, un movimiento de estado suyo ya colocado es lo mejor
  // que se puede ofrecer: no hay nada que cambiar.
  if (offensive.length === 0 && chosen.some(isOwnType)) return;

  const usable = offensive.length > 0 ? offensive : candidates;
  if (usable.length === 0) return;

  const chosenMove = usable[rng.int(usable.length)]!;
  const slots = chosen.map((_, i) => i).filter((i) => !isDamagingMove(chosen[i]!));
  if (slots.length === 0) {
    if (!isDamagingMove(chosenMove)) return;
    slots.push(...chosen.map((_, i) => i));
  }
  chosen[rng.pick(slots)] = chosenMove;
}

/**
 * Quita del saco los movimientos de sueño que el modo no admita.
 *
 * Si no quedara nada —hoy no le pasa a ninguna especie, pero el generador no puede depender de
 * eso— se devuelve el saco entero: un equipo con un movimiento de más vale más que ninguno.
 */
function filterSleep(pool: readonly number[], sleep: SleepMode): readonly number[] {
  if (sleep === 'sin-restriccion') return pool;
  const kept = pool.filter((move) =>
    !sleepMoves.has(move) || (sleep === 'poco-fiables' && unreliableSleepMoves.has(move)));
  return kept.length > 0 ? kept : pool;
}

/**
 * Autodestrucción y Explosión son el mismo movimiento con dos nombres (mismo daño, deja fuera de
 * combate a quien lo usa): no tiene sentido que un mismo Pokémon lleve los dos a la vez.
 */
const SELF_DESTRUCT_MOVES = [120, 153];

/**
 * Si el saco ya tiene uno de los dos movimientos que se autoinfligen KO, quita al otro del saco
 * que se pasa a `ensureDamaging`/`ensureSameType` (para que no lo puedan colar detrás) y, si el
 * sorteo inicial coló los dos a la vez, sustituye el segundo por otro movimiento del saco restante.
 */
function excludeRedundantSelfDestruct(rng: Rng, chosen: number[], pool: readonly number[]): number[] {
  const held = SELF_DESTRUCT_MOVES.find((m) => chosen.includes(m));
  if (held === undefined) return pool as number[];

  const other = SELF_DESTRUCT_MOVES.find((m) => m !== held)!;
  const restricted = pool.filter((m) => m !== other);

  const dupIndex = chosen.indexOf(other);
  if (dupIndex !== -1) {
    const replacement = restricted.filter((m) => !chosen.includes(m));
    chosen[dupIndex] = replacement.length > 0 ? replacement[rng.int(replacement.length)]! : 0;
  }
  return restricted;
}

/**
 * Elige cuatro movimientos garantizando, si la especie lo requiere, el mínimo de ofensivos pedido.
 *
 * En el modo "legales" el movepool puede no tener ningún movimiento ofensivo (pasa con algunas
 * pre-evoluciones a nivel bajo); en ese caso se devuelve lo que haya en vez de fallar, y la
 * validación lo marcará.
 */
function pickMoves(
  rng: Rng,
  species: number,
  form: number,
  mode: MoveMode,
  damaging: DamagingMode,
  sameType: boolean,
  sleep: SleepMode,
  cheated: boolean,
): number[] {
  if (mode === 'recomendados') {
    return getEncounterMoves(species, form, PBR_LEVEL);
  }

  const pool =
    // El saco "chetado" solo tiene sentido con "todo vale": en "legales" reduciría el movepool
    // real de la especie, y ahí ya hay garantías (como el mínimo de ataques) que no deben
    // depender de cuántos movimientos fuertes le toquen en el saco reducido.
    mode === 'todo-vale' && cheated ? cheatedMoves
    : mode === 'legales' ? [...getLegalMovepool(species, form, { level: PBR_LEVEL })]
    : selectableMoves;

  if (pool.length === 0) return getEncounterMoves(species, form, PBR_LEVEL);

  // El sueño se quita del saco y no de los cuatro elegidos: así `ensureDamaging` y `ensureSameType`,
  // que sortean de este mismo saco, tampoco pueden volver a meterlo por detrás.
  const allowed = filterSleep(pool, sleep);

  const chosen = rng.sample(allowed, 4);
  while (chosen.length < 4) chosen.push(0);

  const movePool = excludeRedundantSelfDestruct(rng, chosen, allowed);

  if (needsDamagingMove(species)) {
    ensureDamaging(rng, chosen, movePool, damaging === 'dos' ? 2 : 1);
  }
  // Después de los ataques, y no antes: al revés, `ensureDamaging` podría pisar el movimiento de
  // su tipo si resultara ser de estado.
  if (mode === 'todo-vale' && sameType) {
    ensureSameType(rng, chosen, movePool, getPersonal(species, form).types);
  }
  return chosen;
}

export interface RandomPokemon extends PokemonDraft {
  nature: number;
  gender: number;
  shiny: boolean;
}

/** Probabilidad de moveset "chetado" para un Pokémon del 10% con peores estadísticas. */
const CHEATED_MOVES_CHANCE = 0.15;

export function generatePokemon(rng: Rng, options: RandomOptions, species?: number): RandomPokemon {
  const chosen = species ?? rng.pick(options.onlyFinalForms ? finalFormSpecies : allSpecies);
  const form = 0; // PBR usa la forma base salvo casos concretos; se editan a mano.
  const info = getPersonal(chosen, form);

  const ability =
    options.ability === 'legal'
      ? rng.pick(info.abilities.filter((a) => a !== 0))
      : rng.range(1, 123);

  const worstStats = options.onlyFinalForms ? worstStatsFinalForms : worstStatsAllSpecies;
  const cheated = worstStats.has(chosen) && rng.chance(CHEATED_MOVES_CHANCE);

  const drawMoves = (): number[] =>
    pickMoves(rng, chosen, form, options.moves, options.damaging, options.sameTypeMove, options.sleep, cheated);

  const pokemon: RandomPokemon = {
    species: chosen,
    form,
    level: PBR_LEVEL,
    moves: drawMoves(),
    ability: ability ?? info.abilities[0]!,
    heldItem:
      options.item === 'aleatorio' ? rng.pick(heldItems)
      : options.item === 'aleatorio-util' ? rng.pick(usefulHeldItems)
      : 0,
    evs: options.evs === 'equitativos' ? evenEvs() : randomEvs(rng),
    ivs: randomIvs(rng, options.ivs),
    nature: rng.int(25),
    gender: 0,
    shiny: false,
  };
  if (options.balance !== 'ninguno' && options.moves !== 'recomendados') balanceMoves(pokemon, drawMoves);
  return pokemon;
}

/** Notas (ver `battleScore`) entre las que se busca que caiga cada Pokémon y la media del pase. */
const POKEMON_BAND = [-0.7, -0.2] as const;
const TEAM_BAND = [-0.6, -0.35] as const;
const MOVE_ATTEMPTS = 40;
const TEAM_ATTEMPTS = 12;

const distanceTo = ([low, high]: readonly [number, number], score: number): number =>
  Math.max(low - score, score - high, 0);

/**
 * Vuelve a sortear los movimientos hasta que el conjunto entre en la franja, o se queda con el que
 * más se acerque: un Dialga nunca será corriente, pero puede llevar algo que no lo haga imparable.
 */
function balanceMoves(pokemon: RandomPokemon, drawMoves: () => number[]): void {
  let best = pokemon.moves;
  let bestDistance = distanceTo(POKEMON_BAND, battleScore(pokemon));
  for (let i = 0; i < MOVE_ATTEMPTS && bestDistance > 0; i++) {
    const moves = drawMoves();
    const distance = distanceTo(POKEMON_BAND, battleScore({ ...pokemon, moves }));
    if (distance < bestDistance) { best = moves; bestDistance = distance; }
  }
  pokemon.moves = best;
}

/**
 * Acerca el pase entero a la franja común cambiando al Pokémon que más tira de él. El sustituto es
 * legendario solo si lo era el que se va, así que el rango de legendarios pedido se respeta.
 */
function balanceTeam(rng: Rng, team: RandomPokemon[], options: RandomOptions, pool: readonly number[]): void {
  const mean = (list: readonly RandomPokemon[]): number =>
    list.reduce((sum, pk) => sum + battleScore(pk), 0) / list.length;

  let current = distanceTo(TEAM_BAND, mean(team));
  for (let i = 0; i < TEAM_ATTEMPTS && current > 0; i++) {
    const scores = team.map(battleScore);
    const tooStrong = mean(team) > TEAM_BAND[1];
    const index = scores.indexOf(tooStrong ? Math.max(...scores) : Math.min(...scores));
    const special = isSpecial(team[index]!.species);
    const candidates = pool.filter((s) => isSpecial(s) === special && !team.some((pk) => pk.species === s));
    if (candidates.length === 0) return;
    const changed = [...team];
    changed[index] = generatePokemon(rng, options, rng.pick(candidates));
    const distance = distanceTo(TEAM_BAND, mean(changed));
    if (distance < current) { team[index] = changed[index]!; current = distance; }
  }
}

export interface RandomPass {
  pokemon: RandomPokemon[];
  /** Se conserva para que la UI sepa que no debe mostrar el contenido todavía. */
  secret: boolean;
}

/** Recorta un número al rango pedido, para que un valor absurdo en las opciones no rompa el sorteo. */
const clamp = (value: number, min: number, max: number): number =>
  Math.min(max, Math.max(min, Math.round(value) || 0));

export function generatePass(rng: Rng, options: RandomOptions = DEFAULT_OPTIONS): RandomPass {
  const species: number[] = [];
  const pool = options.onlyFinalForms ? finalFormSpecies : allSpecies;

  const min = clamp(options.minLegendaries, 0, TEAM_SIZE);
  // Un máximo por debajo del mínimo es un formulario a medio tocar, no una petición: manda el mínimo.
  const max = clamp(options.maxLegendaries, min, TEAM_SIZE);

  if (min > 0) {
    // Hoy ningún legendario evoluciona, así que el filtro no quita nada; está para que las dos
    // reglas no puedan contradecirse si algún día cambian los datos.
    const specials = options.onlyFinalForms ? specialSpecies.filter(isFinalForm) : specialSpecies;
    species.push(...rng.sample(specials, min));
  }

  /*
   * El tope se aplica al relleno: mientras quepan especiales se sortea del saco entero, y en cuanto
   * se alcanza el máximo se pasa a uno sin ellos. Con 0-6 el saco recortado es el mismo de siempre
   * y no se llega a usar, así que una semilla antigua sigue dando exactamente el mismo lote.
   */
  const withoutSpecials = max >= TEAM_SIZE ? pool : pool.filter((s) => !isSpecial(s));
  let placed = species.length;
  while (species.length < TEAM_SIZE) {
    const candidate = rng.pick(placed >= max ? withoutSpecials : pool);
    if (species.includes(candidate)) continue;
    species.push(candidate);
    if (isSpecial(candidate)) placed++;
  }

  const pokemon = rng.shuffle(species).map((s) => generatePokemon(rng, options, s));
  if (options.balance !== 'ninguno') balanceTeam(rng, pokemon, options, pool);

  return {
    pokemon,
    secret: options.secret,
  };
}

/** Victorias del primer pase entre las que una pareja se da por igualada. */
const FAIR_RANGE = [0.4, 0.6] as const;
const PAIR_ATTEMPTS = 12;
const PAIR_BATTLES = 60;

/** Un rival igualado para un pase, o el que más se acerque de los que se prueban. */
function generateRival(rng: Rng, options: RandomOptions, pass: RandomPass): RandomPass {
  let best: RandomPass | undefined;
  let bestDistance = Infinity;
  for (let i = 0; i < PAIR_ATTEMPTS && bestDistance > 0; i++) {
    const rival = generatePass(rng, options);
    const { winRate } = compareTeams(pass.pokemon, rival.pokemon, PAIR_BATTLES, rng.next());
    const distance = distanceTo(FAIR_RANGE, winRate);
    if (distance < bestDistance) { best = rival; bestDistance = distance; }
  }
  return best!;
}

/** Pases de un lote uno a uno, para que la interfaz pueda respirar entre ellos. */
export function* passSequence(rng: Rng, count: number, options: RandomOptions): Generator<RandomPass> {
  let previous: RandomPass | undefined;
  for (let i = 0; i < count; i++) {
    const pass: RandomPass = options.balance === 'parejas' && previous !== undefined
      ? generateRival(rng, options, previous)
      : generatePass(rng, options);
    // Los pares cierran pareja; con un número impar, el último se queda sin rival.
    previous = i % 2 === 0 ? pass : undefined;
    yield pass;
  }
}

/** Lote de N pases a partir de una sola semilla, para poder reproducirlo entero. */
export function generatePasses(count: number, options: RandomOptions = DEFAULT_OPTIONS, seed?: number): RandomPass[] {
  return [...passSequence(new Rng(seed), count, options)];
}

/** Resumen legible de un equipo, para depurar y para la vista previa. */
export function describePass(pass: RandomPass, names: string[], lang: Lang = 'es'): string {
  const moves = moveNames(lang);
  return pass.pokemon
    .map((pk) => `${names[pk.species]} (${pk.moves.map((m) => moves[m] ?? '-').join(', ')})`)
    .join(' | ');
}

export { isSpecial };
