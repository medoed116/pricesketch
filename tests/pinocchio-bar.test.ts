import { test, expect } from 'bun:test';
import { priceAction, priceActionParameters } from '../src/trading-intelligence/price-action/patterns';
import { defaultPinocchioOptions, classifyPinocchio } from '../src/trading-intelligence/price-action/pinocchio';
import { calculatePriceAction } from '../src/trading-intelligence/price-action/transport';
import { restorePaConfig, defaultPaConfig } from '../src/chart/price-action-settings';
import { input, mirror, pivot } from './fixtures/price-action/manual';
import type { Ohlc } from './fixtures/price-action/manual';
const ideal: Ohlc[] = [[98,108,96,104],[102,112,100,104],[104,108,94,99]];
const p = { ...defaultPinocchioOptions(), medium: true };
const options = { patterns: ['pinocchio'] as const, pivot, pinocchio: p };
const withBar = (i: number, bar: Ohlc): Ohlc[] => ideal.map((b,j)=>j===i?bar:b);
function check(rows: Ohlc[], quality: 'ideal'|'medium'|undefined) {
    for (const reflected of [false,true]) {
        const original=input(rows), source=reflected?mirror(original):original;
        const r=priceAction(source,options).signals;
        if (!quality) { expect(r).toEqual([]); continue; }
        expect(r.length).toBe(1);
        expect(r[0]).toMatchObject({kind:'pinocchio',quality,direction:reflected?'bullish':'bearish',index:2,anchorIndex:1,time:60,
            price:reflected?-rows[1][1]:rows[1][1],confirmedAt:180,availableAt:180,sourceIndices:[0,1,2]});
    }
}
test('Идеал: точная треть, глаза ровно 50%, произвольный диапазон глаз и зеркальность',()=>{
    check(ideal,'ideal');
    check(withBar(2,[103,103,94,99]),'ideal'); // правый глаз не достиг начала носа
    check(withBar(0,[50,108,40,104]),'ideal'); // длинный левый глаз
    check(withBar(1,[104,112,100,102]),'ideal'); // цвет центральной свечи не важен
});
test('Среднее качество: отдельные нарушения идеала и граничные допуски',()=>{
    check(withBar(0,[98,108,96,105]),'medium');
    check(withBar(0,[98,103.2,96,103]),'medium'); // недостижение ровно 10%
    check(withBar(0,[98,108.8,96,104]),'medium'); // ровно 60%
    check(withBar(1,[102,112,100,105]),'medium');
    check(withBar(2,[104,108.8,94,99]),'medium');
    check(withBar(0,[98,104,96,104]),'medium'); // касание начала носа без выступа
});
test('Отказ: слишком высокий глаз, тело глаза, недостижение, незакрытый пробой, плоский центр',()=>{
    check(withBar(0,[98,108.9,96,104]),undefined);
    check(withBar(2,[104,108.9,94,99]),undefined);
    check(withBar(0,[98,108,96,106.1]),undefined);
    check(withBar(0,[98,103.1,96,103]),undefined);
    check(withBar(2,[104,108,94,100]),undefined);
    check(withBar(2,[104,112,94,99]),undefined);
    check(withBar(1,[104,104,104,104]),undefined);
    check(withBar(1,[100,112,100,106]),undefined); // нос/тело=1
});
test('Доджи с выраженным носом допустим, не делим на нулевое тело',()=>{
    check(withBar(1,[104,112,100,104]),'ideal');
});
test('Категории взаимоисключающие и независимо включаются, идеал не превращается в средний',()=>{
    const rows=withBar(0,[98,108,96,105]);
    for(const [i,m] of [[true,true],[true,false],[false,true],[false,false]]){
        const o={...options,pinocchio:{...p,ideal:i,medium:m}};
        expect(priceAction(input(ideal),o).signals.map(s=>s.quality)).toEqual(i?['ideal']:[]);
        expect(priceAction(input(rows),o).signals.map(s=>s.quality)).toEqual(m?['medium']:[]);
    }
    expect(priceAction(input(ideal),{patterns:['pinocchio']}).signals.map(s=>s.quality)).toEqual(['ideal']);
    expect(priceAction(input(rows),{patterns:['pinocchio']}).signals).toEqual([]);
});
test('Подтверждение третьей свечой: время, задержка, открытая свеча, каждый префикс',()=>{
    const source=input([...ideal,[99,100,95,97],[97,98,95,96]]);
    for(const raw of [source,mirror(source)]){
        const full=priceAction(raw,options).signals;
        expect(full.length).toBe(1);
        for(let n=0;n<=raw.bars.length;n++) expect(priceAction({...raw,bars:raw.bars.slice(0,n)},options).signals).toEqual(full.filter(s=>s.index<n));
        for(const asOf of [0,60,120,179,180,240,300]) expect(priceAction({...raw,asOf},options).signals).toEqual(full.filter(s=>s.availableAt<=asOf&&s.confirmedAt<=asOf));
        expect(priceAction({...raw,bars:raw.bars.map((b,i)=>({...b,closed:i!==2}))},options).signals).toEqual([]);
        const delayed={...raw,bars:raw.bars.map((b,i)=>({...b,availableAt:i===0?500:b.availableAt})),asOf:499};
        expect(priceAction(delayed,options).signals).toEqual([]);
        expect(priceAction({...delayed,asOf:500},options).signals[0].availableAt).toBe(500);
    }
});
test('Параметры и Worker: отказ от неверных допусков, сериализация, направления, старый Pin Bar',()=>{
    for(const bad of [{maxLeftEye:1},{maxRightEye:NaN},{leftBodyAllowance:-1},{minNoseBody:3},{maxTailFraction:.2},{maxBodyTailFraction:.2},{leftShortAllowance:Infinity},{ideal:1}]){
        expect(()=>priceActionParameters({...options,pinocchio:{...p,...bad} as typeof p})).toThrow();
    }
    const source=input(ideal), job={kind:'pinocchio' as const,options,direction:'all' as const};
    const r=calculatePriceAction(structuredClone({requestId:42,input:source,jobs:[job]}));
    expect(r.ok).toBe(true);
    if(r.ok) expect(r.signals).toEqual(priceAction(source,options).signals);
    const filtered=calculatePriceAction({requestId:43,input:source,jobs:[{...job,direction:'bullish'}]});
    expect(filtered.ok && filtered.signals).toEqual([]);
    const old={patterns:['pin'] as const,pin:{minTailBody:2,maxNoseFraction:.1,bodyZoneFraction:.25}};
    expect(priceAction(input([[9,12,0,12]]),old).signals[0].kind).toBe('pin');
    expect(priceActionParameters(old)).not.toHaveProperty('pinocchio');
    const config={...defaultPaConfig(),options};
    expect(restorePaConfig(JSON.parse(JSON.stringify(config)))).toEqual(config);
});
test('Геометрия не зависит от масштаба цены и знака цены',()=>{
    for(const factor of [.00001,1,1000]){
        const source=input(ideal.map(b=>b.map(x=>x*factor-200*factor) as Ohlc));
        source.tickSize*=factor;
        expect(priceAction(source,options).signals.map(s=>s.quality)).toEqual(['ideal']);
    }
    const b=input(ideal).bars;
    expect(classifyPinocchio(b[0],b[1],b[2],'bearish',p,1e-10)).toBe('ideal');
});
