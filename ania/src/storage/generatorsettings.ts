/**
 * Ajustes del generador que se recuerdan entre sesiones.
 *
 * Van a localStorage como el idioma: son cuatro datos sueltos y hacen falta de forma síncrona al
 * pintar el formulario. La semilla se queda fuera a propósito: recordarla haría que la siguiente
 * visita volviera a sacar exactamente los mismos pases sin que nadie lo hubiera pedido.
 */
import { DEFAULT_OPTIONS, type RandomOptions, TEAM_SIZE } from '../gen/random.ts';

const SETTINGS_KEY = 'ania-plus:generator';

/** Tope del campo «cuántos pases». */
export const MAX_COUNT = 100;
/** 10 caracteres útiles en el juego, más los 3 del marcador {n}. */
export const MAX_NAME_LENGTH = 13;

export interface GeneratorSettings {
  options: RandomOptions;
  count: number;
  trainerName: string;
}

/** Claves de opción que se eligen de una lista cerrada. */
type ChoiceOption = {
  [K in keyof RandomOptions]: RandomOptions[K] extends string ? (string extends RandomOptions[K] ? never : K) : never
}[keyof RandomOptions];

/**
 * Valores admitidos de cada lista. Es un `Record` y no un array para que el compilador proteste si
 * se añade un modo en `random.ts` y se olvida aquí: si no, ese modo nunca se recordaría.
 */
const CHOICES: { [K in ChoiceOption]: Record<RandomOptions[K], true> } = {
  moves: { recomendados: true, legales: true, 'todo-vale': true },
  damaging: { uno: true, dos: true },
  sleep: { 'sin-restriccion': true, 'poco-fiables': true, ninguno: true },
  ivs: { perfectos: true, aleatorios: true },
  evs: { aleatorios: true, equitativos: true },
  ability: { legal: true, aleatoria: true },
  item: { ninguno: true, aleatorio: true, 'aleatorio-util': true },
  balance: { ninguno: true, pokemon: true, parejas: true },
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isIntegerIn(value: unknown, min: number, max: number): value is number {
  return Number.isInteger(value) && (value as number) >= min && (value as number) <= max;
}

/**
 * Lo guardado puede venir de otra versión de ANIA+, así que se valida campo a campo: lo que falte
 * o ya no exista se queda con el valor de fábrica, sin tirar el resto.
 */
function readOptions(raw: unknown): RandomOptions {
  const options: Record<string, unknown> = { ...DEFAULT_OPTIONS };
  if (!isRecord(raw)) return { ...DEFAULT_OPTIONS };

  for (const [key, fallback] of Object.entries(DEFAULT_OPTIONS)) {
    const value = raw[key];
    if (typeof value !== typeof fallback) continue;
    if (key in CHOICES && !Object.hasOwn(CHOICES[key as ChoiceOption], value as string)) continue;
    if (typeof value === 'number' && !isIntegerIn(value, 0, TEAM_SIZE)) continue;
    options[key] = value;
  }

  const result = options as unknown as RandomOptions;
  // Un rango cruzado no se puede elegir en el formulario: si llega, no hay extremo del que fiarse.
  if (result.minLegendaries > result.maxLegendaries) {
    result.minLegendaries = DEFAULT_OPTIONS.minLegendaries;
    result.maxLegendaries = DEFAULT_OPTIONS.maxLegendaries;
  }
  return result;
}

export function loadGeneratorSettings(): GeneratorSettings {
  let raw: unknown = null;
  try {
    raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? 'null');
  } catch {
    // Almacenamiento bloqueado o JSON roto: se abre con los valores de fábrica.
  }
  const saved = isRecord(raw) ? raw : {};
  return {
    options: readOptions(saved.options),
    count: isIntegerIn(saved.count, 1, MAX_COUNT) ? saved.count : 1,
    trainerName: typeof saved.trainerName === 'string' ? saved.trainerName.slice(0, MAX_NAME_LENGTH) : 'ANIA+',
  };
}

export function saveGeneratorSettings(settings: GeneratorSettings): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
  } catch {
    // Sin sitio o bloqueado: no recordar los ajustes no debe impedir generar.
  }
}
