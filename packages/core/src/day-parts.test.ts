import { describe, expect, it } from 'vite-plus/test';

import { DAY_PARTS, dayPartAt, dayPartById, sungDate, sungOn, sungTime } from './day-parts';

const at = (h: number, m = 0) => dayPartAt(new Date(2026, 11, 23, h, m)).id;

describe('DAY_PARTS', () => {
  it('covers the day once: each part ends where the next begins', () => {
    expect(DAY_PARTS[0]!.from).toBe(0);
    expect(DAY_PARTS.at(-1)!.to).toBe(86_400);
    DAY_PARTS.slice(1).forEach((part, i) => expect(part.from).toBe(DAY_PARTS[i]!.to));
  });
});

describe('dayPartAt', () => {
  it('goes by the clock where the listener is', () => {
    expect(at(0)).toBe('amrit-vela');
    expect(at(5, 59)).toBe('amrit-vela');
    expect(at(6)).toBe('morning');
    expect(at(15, 59)).toBe('midday');
    expect(at(16)).toBe('evening');
    expect(at(23, 59)).toBe('night');
  });
});

describe('dayPartById', () => {
  it('knows its own ids and nothing else', () => {
    for (const part of DAY_PARTS) expect(dayPartById(part.id)).toBe(part);
    expect(dayPartById('teatime')).toBeNull();
    expect(dayPartById(undefined)).toBeNull();
  });
});

describe('sungTime', () => {
  it('reads as a clock does, to five minutes', () => {
    expect(sungTime(0)).toBe('12:00 am');
    expect(sungTime(7 * 3600 + 12 * 60)).toBe('7:10 am');
    expect(sungTime(12 * 3600)).toBe('12:00 pm');
    expect(sungTime(14 * 3600 + 20 * 60)).toBe('2:20 pm');
  });

  it('never leaves the part of the day the shabad is listed under', () => {
    const minutes = (text: string) => {
      const [, h, m, half] = /^(\d+):(\d+) (am|pm)$/.exec(text)!;
      return ((Number(h) % 12) + (half === 'pm' ? 12 : 0)) * 60 + Number(m);
    };
    for (const part of DAY_PARTS) {
      for (const sec of [part.from, part.from + 1, part.to - 1]) {
        const shown = minutes(sungTime(sec)) * 60;
        expect(shown >= part.from && shown < part.to, `${part.id} ${sec}`).toBe(true);
      }
    }
  });
});

describe('sungOn', () => {
  it('says what is known and no more', () => {
    expect(sungOn({ date: '2026-10-01', sungSec: 14 * 3600 + 20 * 60 })).toBe(
      '1 Oct 2026 · 2:20 pm'
    );
    expect(sungOn({ date: '2026-10-01' })).toBe('1 Oct 2026');
    // Midnight is a time, not a missing one.
    expect(sungOn({ sungSec: 0 })).toBe('12:00 am');
    expect(sungOn({})).toBe('');
  });
});

describe('sungDate', () => {
  it('is the day in the file name wherever it is read', () => {
    expect(sungDate('2026-10-01')).toBe('1 Oct 2026');
    expect(sungDate('2024-01-31')).toBe('31 Jan 2024');
  });

  it('leaves anything else as it came', () => {
    expect(sungDate('2024')).toBe('2024');
  });
});
