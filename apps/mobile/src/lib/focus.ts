/**
 * Tells TanStack Query when the app comes back to the front, which only a browser
 * tells it by itself.
 *
 * A phone keeps Home open for days. Told, it works out again what is new since the
 * last visit and what is sung at this hour (@kp/api's useVisiting), and asks for
 * today's Hukamnama. Nothing else is fetched for it: see the root layout's queries.
 */
import { focusManager } from '@tanstack/react-query';
import { AppState } from 'react-native';

AppState.addEventListener('change', (state) => focusManager.setFocused(state === 'active'));
