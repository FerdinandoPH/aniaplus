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
import { getEncounterMoves, getLegalMovepool } from './learn.ts';
import { Rng } from './rng.ts';
import { EV_SINGLE_MAX, EV_TOTAL_MAX, type PokemonDraft } from './validate.ts';

export type MoveMode = 'recomendados' | 'legales' | 'todo-vale';
/** Cuántos movimientos que hagan daño se garantizan al sortear el conjunto. */
export type DamagingMode = 'uno' | 'dos';
export type IvMode = 'perfectos' | 'aleatorios';
export type EvMode = 'aleatorios' | 'equitativos';
export type AbilityMode = 'legal' | 'aleatoria';
export type ItemMode = 'ninguno' | 'aleatorio';
/** Cuánto sueño se le tolera a un equipo sorteado. */
export type SleepMode = 'sin-restriccion' | 'poco-fiables' | 'ninguno';

/** Los seis Pokémon de un pase: también el tope de legendarios que se puede pedir. */
export const TEAM_SIZE = 6;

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
): number[] {
  if (mode === 'recomendados') {
    return getEncounterMoves(species, form, PBR_LEVEL);
  }

  const pool =
    mode === 'legales'
      ? [...getLegalMovepool(species, form, { level: PBR_LEVEL })]
      : selectableMoves;

  if (pool.length === 0) return getEncounterMoves(species, form, PBR_LEVEL);

  // El sueño se quita del saco y no de los cuatro elegidos: así `ensureDamaging` y `ensureSameType`,
  // que sortean de este mismo saco, tampoco pueden volver a meterlo por detrás.
  const allowed = filterSleep(pool, sleep);

  const chosen = rng.sample(allowed, 4);
  while (chosen.length < 4) chosen.push(0);

  if (needsDamagingMove(species)) {
    ensureDamaging(rng, chosen, allowed, damaging === 'dos' ? 2 : 1);
  }
  // Después de los ataques, y no antes: al revés, `ensureDamaging` podría pisar el movimiento de
  // su tipo si resultara ser de estado.
  if (mode === 'todo-vale' && sameType) {
    ensureSameType(rng, chosen, allowed, getPersonal(species, form).types);
  }
  return chosen;
}

export interface RandomPokemon extends PokemonDraft {
  nature: number;
  gender: number;
  shiny: boolean;
}

export function generatePokemon(rng: Rng, options: RandomOptions, species?: number): RandomPokemon {
  const chosen = species ?? rng.pick(options.onlyFinalForms ? finalFormSpecies : allSpecies);
  const form = 0; // PBR usa la forma base salvo casos concretos; se editan a mano.
  const info = getPersonal(chosen, form);

  const ability =
    options.ability === 'legal'
      ? rng.pick(info.abilities.filter((a) => a !== 0))
      : rng.range(1, 123);

  return {
    species: chosen,
    form,
    level: PBR_LEVEL,
    moves: pickMoves(rng, chosen, form, options.moves, options.damaging, options.sameTypeMove, options.sleep),
    ability: ability ?? info.abilities[0]!,
    heldItem: options.item === 'aleatorio' ? rng.pick(heldItems) : 0,
    evs: options.evs === 'equitativos' ? evenEvs() : randomEvs(rng),
    ivs: randomIvs(rng, options.ivs),
    nature: rng.int(25),
    gender: 0,
    shiny: false,
  };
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

  return {
    pokemon: rng.shuffle(species).map((s) => generatePokemon(rng, options, s)),
    secret: options.secret,
  };
}

/** Lote de N pases a partir de una sola semilla, para poder reproducirlo entero. */
export function generatePasses(count: number, options: RandomOptions = DEFAULT_OPTIONS, seed?: number): RandomPass[] {
  const rng = new Rng(seed);
  return Array.from({ length: count }, () => generatePass(rng, options));
}

/** Resumen legible de un equipo, para depurar y para la vista previa. */
export function describePass(pass: RandomPass, names: string[], lang: Lang = 'es'): string {
  const moves = moveNames(lang);
  return pass.pokemon
    .map((pk) => `${names[pk.species]} (${pk.moves.map((m) => moves[m] ?? '-').join(', ')})`)
    .join(' | ');
}

export { isSpecial };
