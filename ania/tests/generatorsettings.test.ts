/**
 * @vitest-environment jsdom
 *
 * Los ajustes del generador sobreviven a cerrar la página. «Otra sesión» se simula recargando los
 * módulos: el estado en memoria se pierde y solo queda lo que haya en localStorage.
 */
import { beforeEach, expect, test, vi } from 'vitest';
import { DEFAULT_OPTIONS } from '../src/gen/random.ts';
import { loadGeneratorSettings } from '../src/storage/generatorsettings.ts';

const KEY = 'ania-plus:generator';

async function newSession(): Promise<HTMLElement> {
  vi.resetModules();
  const { renderGenerator } = await import('../src/ui/generator.ts');
  return renderGenerator();
}

function selectWith(view: HTMLElement, value: string): HTMLSelectElement {
  return [...view.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.value === value))!;
}

beforeEach(() => localStorage.clear());

test('lo elegido en el formulario sigue ahí en la sesión siguiente, salvo la semilla', async () => {
  const view = await newSession();
  const [count, name, seed] = [...view.querySelectorAll<HTMLInputElement>('input:not([type=checkbox])')];
  const type = (input: HTMLInputElement, value: string): void => {
    input.value = value;
    input.dispatchEvent(new Event('input'));
  };
  type(count!, '7');
  type(name!, 'azar{n}');
  type(seed!, 'pikachu');
  const moves = selectWith(view, 'todo-vale');
  moves.value = 'todo-vale';
  moves.dispatchEvent(new Event('change'));
  const box = view.querySelector<HTMLInputElement>('input[type=checkbox]')!;
  box.checked = true;
  box.dispatchEvent(new Event('change'));

  const next = await newSession();
  const inputs = [...next.querySelectorAll<HTMLInputElement>('input:not([type=checkbox])')];
  expect(inputs.slice(0, 3).map((i) => i.value)).toEqual(['7', 'azar{n}', '']);
  expect(selectWith(next, 'todo-vale').value).toBe('todo-vale');
  expect(loadGeneratorSettings().options).toEqual({ ...DEFAULT_OPTIONS, moves: 'todo-vale', onlyFinalForms: true });
});

test('sin nada guardado, o con algo ilegible, salen los valores de fábrica', () => {
  const factory = { options: DEFAULT_OPTIONS, count: 1, trainerName: 'ANIA+' };
  expect(loadGeneratorSettings()).toEqual(factory);
  for (const broken of ['{roto', 'null', '[]', '3', '{"options":[]}']) {
    localStorage.setItem(KEY, broken);
    expect(loadGeneratorSettings()).toEqual(factory);
  }
});

test('un valor que ya no existe se descarta sin perder los demás', () => {
  localStorage.setItem(KEY, JSON.stringify({
    count: 5000,
    trainerName: 'ROJO',
    options: {
      moves: 'inventado', sleep: 'toString', item: 'aleatorio', secret: 'si', evs: 'equitativos',
      minLegendaries: 5, maxLegendaries: 2, desconocida: 1,
    },
  }));
  expect(loadGeneratorSettings()).toEqual({
    count: 1,
    trainerName: 'ROJO',
    options: { ...DEFAULT_OPTIONS, item: 'aleatorio', evs: 'equitativos' },
  });
});
