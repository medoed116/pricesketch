import { expect, test } from 'bun:test';
import { findInstrument } from '../src/data/instruments';
import { specificationRows } from '../src/ui/instrument-specification';
test('спецификация не подменяет dynamic или unknown нулём', () => {
  const dynamic = Object.fromEntries(specificationRows(findInstrument('GDM7')!));
  expect(dynamic['Стоимость шага']).toBe('Ручной ввод в будущем калькуляторе');
  expect(dynamic['Размер лота']).toBe('1');
  expect(dynamic['Шаг цены']).toBe('0.1');
  const fixed = Object.fromEntries(specificationRows(findInstrument('MMH7')!));
  expect(fixed['Стоимость шага']).toBe('0.5 RUB');
  expect(fixed['Источник']).toContain('Данные пользователя');
  const legacy = Object.fromEntries(specificationRows(findInstrument('GD1')!));
  expect(legacy['Стоимость шага']).toBe('Неизвестно');
  expect(Object.fromEntries(specificationRows(findInstrument('IRUS.P')!))['Экспирация']).toContain('∞');
});
