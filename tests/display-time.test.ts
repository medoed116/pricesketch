import { test, expect } from 'bun:test';
import { TickMarkType } from 'lightweight-charts';
import { displayDateTimeLocal, displayDateTimeToUnix, displayFormatters, displayTimezones, readDisplayTimezone, displayTimezoneKey } from '../src/chart/display-time';
import { anchoredLabel } from '../src/chart/label-anchor';

test('фиксированные UTC и IANA различаются при DST, исходное время не меняется', () => {
 const winter=Date.parse('2025-01-15T12:30:00Z')/1000, summer=Date.parse('2025-07-15T12:30:00Z')/1000;
 const ny=displayFormatters('iana:America/New_York'), fixed=displayFormatters('fixed:-5');
 expect(ny.tick(winter as any,TickMarkType.Time)).toBe(fixed.tick(winter as any,TickMarkType.Time));
 expect(ny.tick(summer as any,TickMarkType.Time)).not.toBe(fixed.tick(summer as any,TickMarkType.Time));
 expect(displayFormatters('iana:Europe/London').tick(summer as any,TickMarkType.Time)).toContain('13:30');
 expect(displayFormatters('iana:Europe/Berlin').tick(summer as any,TickMarkType.Time)).toContain('14:30');
 expect(winter).toBe(Date.parse('2025-01-15T12:30:00Z')/1000);
});

test('настройка, гражданская дата и выбор по умолчанию', () => {
 expect(displayTimezones).toHaveLength(14);
 expect(displayTimezones.filter(z=>!z.dynamic).map(z=>z.offset)).toEqual(Array.from({length:11},(_,i)=>i-5));
 expect(readDisplayTimezone({getItem:()=>null})).toBe('fixed:3');
 expect(readDisplayTimezone({getItem:key=>key===displayTimezoneKey?JSON.stringify({version:1,id:'iana:Europe/Berlin'}):null})).toBe('iana:Europe/Berlin');
 expect(readDisplayTimezone({getItem:()=>'{bad'})).toBe('fixed:3');
 expect(displayFormatters('fixed:-5').crosshair({year:2025,month:1,day:1})).toContain('01.01.2025');
 expect(()=>displayFormatters('fixed:6')).toThrow();
});

test('поля даты используют пояс графика, хранят UTC и явно обрабатывают DST', () => {
 const instant=Date.parse('2025-07-15T12:30:45Z')/1000;
 expect(displayDateTimeLocal(instant,true,'fixed:3')).toBe('2025-07-15T15:30:45');
 expect(displayDateTimeToUnix('2025-07-15T15:30:45','fixed:3')).toBe(instant);
 expect(displayDateTimeLocal(instant,true,'iana:America/New_York')).toBe('2025-07-15T08:30:45');
 expect(displayDateTimeToUnix('2025-07-15T08:30:45','iana:America/New_York')).toBe(instant);
 expect(displayDateTimeToUnix('2025-11-02T01:30:00','iana:America/New_York')).toBe(Date.parse('2025-11-02T05:30:00Z')/1000);
 expect(()=>displayDateTimeToUnix('2025-03-09T02:30:00','iana:America/New_York')).toThrow(/не существует/);
});

test('подпись следует координате объекта и исчезает за экраном', () => {
 expect(anchoredLabel(200,100,300,200)).toEqual({x:203,y:97});
 expect(anchoredLabel(50,100,300,200)).toEqual({x:53,y:97});
 expect(anchoredLabel(-1,100,300,200)).toBeUndefined();
 expect(anchoredLabel(301,100,300,200)).toBeUndefined();
 expect(anchoredLabel(NaN,100,300,200)).toBeUndefined();
});
