import { expect, it } from 'vite-plus/test';

import { otherScript, parseSearchScript } from './search-script';

it('reads anything but "pa" as roman', () => {
  expect(parseSearchScript('pa')).toBe('pa');
  expect(parseSearchScript('en')).toBe('en');
  expect(parseSearchScript('hi')).toBe('en');
  expect(parseSearchScript(null)).toBe('en');
});

it('switches back and forth', () => {
  expect(otherScript('en')).toBe('pa');
  expect(otherScript(otherScript('en'))).toBe('en');
});
