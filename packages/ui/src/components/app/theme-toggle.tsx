/**
 * Light, dark, or whatever the device says.
 *
 * One button that steps through the three, as on hukamnama.app: a menu was two clicks
 * for something with three answers. "System" stays one of them because it is a real
 * preference, and a switch between two would take it from anyone who had it.
 */
import { Monitor, Moon, Sun } from 'lucide-react';

import { useTheme, type ThemeChoice } from '../../lib/theme';
import { Button } from '../ui/button';

const CHOICES = {
  light: { label: 'Light', icon: Sun, next: 'dark' },
  dark: { label: 'Dark', icon: Moon, next: 'system' },
  system: { label: 'System', icon: Monitor, next: 'light' },
} as const satisfies Record<ThemeChoice, { label: string; icon: typeof Sun; next: ThemeChoice }>;

/** The icon is the choice in use, not the one a click brings. */
export function ThemeToggle() {
  const { choice, set } = useTheme();
  const { label, icon: Icon, next } = CHOICES[choice];

  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={`Theme: ${label}`}
      title={`Theme: ${label}`}
      onClick={() => set(next)}
    >
      <Icon />
    </Button>
  );
}
