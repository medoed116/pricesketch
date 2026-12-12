export const profitunityProfiles = ['tc2004', 'ntd1998', 'profitunity2021'] as const;
export type ProfitunityProfile = typeof profitunityProfiles[number];
export const profileFeatures = {
    tc2004: ['divergent', 'wise', 'fractals'],
    ntd1998: ['fractals', 'ao', 'ac', 'zones', 'dimensions', 'balance'],
    profitunity2021: ['divergent', 'fractals'],
} as const;
export const profitunityFamilies = ['divergent', 'wise', 'fractals', 'ao', 'ac', 'zones', 'dimensions', 'balance'] as const;
export type ProfitunityFamily = typeof profitunityFamilies[number];
export function defaultProfile(family: ProfitunityFamily): ProfitunityProfile {
    return family === 'wise' ? 'tc2004' : family === 'divergent' ? 'profitunity2021' : 'ntd1998';
}
export function supports(profile: ProfitunityProfile, family: ProfitunityFamily): boolean {
    return (profileFeatures[profile] as readonly string[]).includes(family);
}
