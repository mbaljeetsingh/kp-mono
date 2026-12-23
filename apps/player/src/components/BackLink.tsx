/** The way up from a page, named for where it goes. */
import { ChevronLeft } from 'lucide-react';

/** For a `Link`. A class, because each goes to a route of its own. */
export const BACK_LINK =
  'flex items-center gap-1 self-start text-sm text-muted-foreground hover:text-foreground';

export function Back({ to }: { to: string }) {
  return (
    <>
      <ChevronLeft className="size-4" />
      {to}
    </>
  );
}
