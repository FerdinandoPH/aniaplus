/**
 * Potencia, precisión y categoría de los movimientos de Gen 4, sacadas de Pokémon Showdown (MIT).
 *
 *   npm run extract:showdown -- <carpeta con el código de Pokémon Showdown>
 *
 * PKHeX no trae estos datos (ver `gen4-status-moves.ts`). Showdown describe la última generación
 * en `data/moves.ts` y cada `data/mods/genN/moves.ts` solo apunta lo que cambia hacia atrás, así
 * que se aplican en cadena de la 9 a la 4. Se leen como texto: aquí no se ejecuta nada suyo.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const source = process.argv[2];
if (!source) throw new Error('Falta la carpeta con el código de Pokémon Showdown');

const LAYERS = ['data/moves.ts', ...[8, 7, 6, 5, 4].map((g) => `data/mods/gen${g}/moves.ts`)];
const MAX_MOVE = 467;
const FIELDS = ['num', 'accuracy', 'basePower', 'category', 'priority', 'multihit', 'target', 'selfdestruct', 'flags', 'self'];

type Raw = Record<string, string>;
const table = new Map<string, Raw>();

for (const layer of LAYERS) {
  const text = readFileSync(join(source, layer), 'utf8').replace(/\r/g, '');
  for (const [, id, body] of text.matchAll(/^\t"?(\w+)"?: \{\n([\s\S]*?)^\t\},$/gm)) {
    const fields: Raw = {};
    // Solo los campos de primer nivel (dos tabuladores), sean de una línea o un bloque.
    for (const [, key, inline, block] of body!.matchAll(/^\t\t(\w+): (?:(.*),$|\{\n([\s\S]*?)^\t\t\},$)/gm)) {
      fields[key!] = inline ?? block!;
    }
    const base = fields['inherit'] === 'true' ? table.get(id!) ?? {} : {};
    const merged: Raw = { ...base };
    for (const key of FIELDS) if (fields[key] !== undefined) merged[key] = fields[key]!;
    table.set(id!, merged);
  }
}

export interface MoveStats {
  /** Potencia base; 0 si es de estado o si depende de las circunstancias. */
  power: number;
  /** Precisión de 1 a 100; 100 también para los que no pueden fallar. */
  accuracy: number;
  category: 'physical' | 'special' | 'status';
  priority?: number;
  /** Golpes de media. */
  hits?: number;
  /** A quién alcanza en dobles si no es a un único rival. */
  spread?: 'foes' | 'all';
  recharge?: true;
  charge?: true;
  selfDestruct?: true;
  /** Baja las estadísticas ofensivas de quien lo usa. */
  selfDrop?: true;
}

const stats: (MoveStats | null)[] = Array.from({ length: MAX_MOVE + 1 }, () => null);
for (const raw of table.values()) {
  const num = Number(raw['num']);
  if (!(num >= 1 && num <= MAX_MOVE)) continue;
  const entry: MoveStats = {
    power: Number(raw['basePower']),
    accuracy: raw['accuracy'] === 'true' ? 100 : Number(raw['accuracy']),
    category: raw['category']!.replace(/"/g, '').toLowerCase() as MoveStats['category'],
  };
  if (Number(raw['priority'] ?? 0) !== 0) entry.priority = Number(raw['priority']);
  // De 2 a 5 golpes son 3 de media en Gen 4 (3/8, 3/8, 1/8, 1/8).
  if (raw['multihit']) entry.hits = raw['multihit'].startsWith('[') ? 3 : Number(raw['multihit']);
  if (raw['target'] === '"allAdjacentFoes"') entry.spread = 'foes';
  if (raw['target'] === '"allAdjacent"') entry.spread = 'all';
  if (/recharge: 1/.test(raw['flags'] ?? '')) entry.recharge = true;
  if (/charge: 1/.test((raw['flags'] ?? '').replace('recharge', ''))) entry.charge = true;
  if (raw['selfdestruct'] === '"always"') entry.selfDestruct = true;
  if (/(atk|spa): -/.test(raw['self'] ?? '')) entry.selfDrop = true;
  stats[num] = entry;
}

const missing = stats.flatMap((s, i) => (i > 0 && (s === null || Number.isNaN(s.power) || Number.isNaN(s.accuracy)) ? [i] : []));
if (missing.length > 0) throw new Error(`Movimientos sin datos: ${missing.join(', ')}`);

const out = join(import.meta.dirname, '..', 'src', 'data', 'showdown');
mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'movestats.json'), JSON.stringify(stats));
console.log(`movestats.json: ${MAX_MOVE} movimientos`);
