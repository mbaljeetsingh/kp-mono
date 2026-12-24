/**
 * Which letters this listener searches with, remembered on this device.
 *
 * In localStorage rather than an account: listening needs no account, and the
 * choice belongs to whoever is holding this screen. Every component reads the
 * same key, which keeps the search box and the read-along's in step.
 */
import { parseSearchScript, SEARCH_SCRIPT_KEY, type SearchScript } from '@kp/core';
import { useRouter } from '@tanstack/react-router';
import { useLocalStorage } from 'usehooks-ts';

function deserialize(raw: string): SearchScript {
  try {
    return parseSearchScript(JSON.parse(raw));
  } catch {
    return 'en';
  }
}

export function useSearchScript(): [SearchScript, (script: SearchScript) => void] {
  const [script, setScript] = useLocalStorage<SearchScript>(SEARCH_SCRIPT_KEY, 'en', {
    deserializer: deserialize,
  });
  const router = useRouter();

  function switchTo(next: SearchScript) {
    setScript(next);
    // What is typed in Search means other letters now, whichever box switched them.
    if (router.state.location.pathname === '/search') {
      void router.navigate({ to: '/search', search: { q: '' }, replace: true });
    }
  }

  return [script, switchTo];
}
