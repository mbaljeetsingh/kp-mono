/**
 * Which letters this listener searches with, remembered on this phone.
 *
 * The phone's half of apps/player/src/lib/search-script.ts, over MMKV: read
 * synchronously, so the box is right from the first frame, and through
 * `useMMKVString`, so Search and the read-along's box stay in step.
 */
import { parseSearchScript, SEARCH_SCRIPT_KEY, type SearchScript } from '@kp/core';
import { useMMKVString } from 'react-native-mmkv';

import { useSearchKeys } from './search-keys';
import { mmkv } from './storage';

export function useSearchScript(): [SearchScript, (script: SearchScript) => void] {
  const [raw, setRaw] = useMMKVString(SEARCH_SCRIPT_KEY, mmkv);

  function switchTo(next: SearchScript) {
    setRaw(next);
    // What is typed in Search means other letters now, whichever box switched them.
    useSearchKeys.getState().setTerm('');
  }

  return [parseSearchScript(raw), switchTo];
}
