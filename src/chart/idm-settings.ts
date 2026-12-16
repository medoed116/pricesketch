import { checkIdmParameters, idmDefaults } from '../trading-intelligence/smc/idm-chart-contract';

export const idmSettingsKey = 'pricesketch.smc.structural-idm.v3';
export const defaultIdmSettings = {
  enabled: false, bullish: true, bearish: true, active: true, history: true, inactive: false, labels: true,
  bullColor: '#36c8a5', bearColor: '#ef7083', historyColor: '#8b919c', inactiveColor: '#927f9e', width: 1, style: 'dashed' as 'solid' | 'dashed' | 'dotted',
  parameters: idmDefaults,
};
export type IdmSettings = typeof defaultIdmSettings;
export function normalizeIdmSettings(value: Partial<IdmSettings>): IdmSettings {
  const s = { ...defaultIdmSettings, ...value, parameters: { ...idmDefaults, ...value.parameters } };
  checkIdmParameters(s.parameters);
  for (const k of ['enabled','bullish','bearish','active','history','inactive','labels'] as const)
    if (typeof s[k] !== 'boolean') throw new Error('Некорректный переключатель IDM');
  if (![s.bullColor,s.bearColor,s.historyColor,s.inactiveColor].every(c => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c)) ||
      !Number.isInteger(s.width) || s.width < 1 || s.width > 4 || !['solid','dashed','dotted'].includes(s.style))
    throw new Error('Некорректный стиль IDM');
  return s;
}
export function readIdmSettings(storage?: Pick<Storage, 'getItem'>) {
  try {
    storage ??= localStorage;
    const saved = storage.getItem(idmSettingsKey);
    if (saved !== null) return normalizeIdmSettings(JSON.parse(saved));
    const v2 = storage.getItem('pricesketch.smc.structural-idm.v2');
    const legacy = normalizeIdmSettings(JSON.parse(v2 ?? storage.getItem('pricesketch.smc.structural-idm.v1') ?? '{}'));
    if (v2 === null) legacy.history = true;
    const previous = { bullColor: '#69cfa9', bearColor: '#e99d89', historyColor: '#9298a0' };
    for (const key of Object.keys(previous) as (keyof typeof previous)[]) {
      if (legacy[key].toLowerCase() === previous[key]) legacy[key] = defaultIdmSettings[key];
    }
    return legacy;
  } catch { return normalizeIdmSettings({}); }
}
