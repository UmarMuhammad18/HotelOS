import { describe, expect, it } from 'vitest';
import type { Portfolio } from '../lib/types';
import { changeMinutes, changePercent, changePoints, csvCell, findOutliers, niceTicks, parseCsv, toCsv } from './logic';

describe('CSV', () => {
  it('quotes separators and defuses formulas but leaves negative numbers alone', () => {
    expect(csvCell('a "b", c')).toBe('"a ""b"", c"');
    expect(csvCell('=HYPERLINK("x")')).toBe(`"'=HYPERLINK(""x"")"`);
    expect(csvCell(-4)).toBe('-4');
    expect(csvCell(null)).toBe('');
  });
  it('round-trips and reports the line each row starts on', () => {
    const rows = parseCsv('\ufeff' + toCsv([['number', 'note'], ['101', 'two\nlines, "quoted"'], ['102', '']]) + '\r\n\r\n103,x');
    expect(rows).toEqual([{ line: 1, cells: ['number', 'note'] }, { line: 2, cells: ['101', 'two\nlines, "quoted"'] }, { line: 4, cells: ['102', ''] }, { line: 7, cells: ['103', 'x'] }]);
  });
});
describe('separators', () => { it('reads semicolon files from Excel', () => expect(parseCsv('number;floor\r\n101;1')[1].cells).toEqual(['101', '1'])); });
describe('comparisons', () => {
  it('says when there is nothing to compare with', () => { expect(changePercent(5, 0, 30).text).toMatch(/No earlier/); expect(changePoints(.9, null, 7).tone).toBe('idle'); });
  it('treats faster as better', () => { expect(changeMinutes(20, 32, 7)).toEqual({ text: '12 min faster than the previous 7 days', tone: 'ok' }); expect(changeMinutes(40, 32, 7).tone).toBe('bad'); });
  it('uses points for rates and percent for totals', () => { expect(changePoints(.91, .9, 30).text).toBe('Up 1 point on the previous 30 days'); expect(changePercent(80, 100, 30)).toEqual({ text: 'Down 20% on the previous 30 days', tone: 'bad' }); });
});
describe('niceTicks', () => {
  it('covers the maximum with round steps', () => { expect(niceTicks(37)).toEqual([0, 10, 20, 30, 40]); expect(niceTicks(0)).toEqual([0, 1]); expect(niceTicks(3, 4, true)).toEqual([0, 1, 2, 3]); });
});
describe('findOutliers', () => {
  const row = (id: string, over: Partial<Portfolio['properties'][number]> = {}) => ({ property: { id, name: id, currency: 'GBP' }, occupancy: .7, revparMinor: 10000, revenueMinor: 1, activeTasks: 20, overdueTasks: 1, medianMinutes: 30, reviewAverage: 4.4, ...over }) as Portfolio['properties'][number];
  it('stays quiet when properties are alike, or there is only one', () => { expect(findOutliers([row('a'), row('b')])).toEqual([]); expect(findOutliers([row('a', { overdueTasks: 19 })])).toEqual([]); });
  it('names the property that is behind, problems first', () => {
    const found = findOutliers([row('a'), row('b', { overdueTasks: 9, medianMinutes: 60 }), row('c', { occupancy: .9 })]);
    expect(found[0]).toMatchObject({ propertyId: 'b', tone: 'bad' }); expect(found.at(-1)).toMatchObject({ propertyId: 'c', tone: 'ok' });
    expect(found.some((o) => o.text.startsWith('9 of 20 active tasks are overdue'))).toBe(true);
  });
  it('does not compare money across currencies', () => {
    const other = row('b', { revparMinor: 90000 }); other.property = { ...other.property, currency: 'JPY' };
    expect(findOutliers([row('a'), other])).toEqual([]);
  });
});
