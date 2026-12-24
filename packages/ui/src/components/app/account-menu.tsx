/**
 * The signed-in account control: an avatar that opens onto who you are and the
 * way out.
 *
 * Shared, because both apps need the same two things — the address the work is
 * being attributed to, and Sign out — and the workbench had them as loose text
 * and a bare button pinned to the bottom of the sidebar, where a long queue
 * pushed them off the screen entirely.
 */
import { LogOut, Trash2 } from 'lucide-react';

import { Avatar, AvatarFallback } from '../ui/avatar';
import { Button } from '../ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '../ui/dropdown-menu';

export function AccountMenu({
  email,
  onSignOut,
  onDeleteAccount,
  variant = 'avatar',
}: {
  email: string;
  onSignOut: () => void;
  /**
   * Opens the app's own confirmation; the menu only offers the way in. Left
   * out by the workbench: a contributor tidying a queue is the last person who
   * should find "delete everything" one slip below Sign out.
   */
  onDeleteAccount?: () => void;
  /**
   * `row` carries the address beside the initial, for a sidebar that has the
   * width for it: a bare circle says only that somebody is signed in, and
   * which account the work is being attributed to is exactly the thing worth
   * saying on a shared machine. `avatar` is for the phone header, where a
   * truncated address would crowd out the title.
   */
  variant?: 'avatar' | 'row';
}) {
  // An address with no local part is not worth a blank circle.
  const initial = email.slice(0, 1).toUpperCase() || '?';

  return (
    <DropdownMenu>
      {/* Base UI composes through `render`, not Radix's `asChild`. */}
      <DropdownMenuTrigger
        render={
          variant === 'row' ? (
            <Button
              variant="ghost"
              className="h-auto w-full justify-start gap-2 px-2 py-1.5"
              aria-label="Account"
            />
          ) : (
            <Button variant="ghost" size="icon" className="rounded-full" aria-label="Account" />
          )
        }
      >
        <Avatar className="size-7 shrink-0">
          <AvatarFallback className="text-xs">{initial}</AvatarFallback>
        </Avatar>
        {variant === 'row' ? (
          <span className="min-w-0 flex-1 truncate text-left text-sm font-normal text-muted-foreground">
            {email}
          </span>
        ) : null}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuLabel className="truncate font-normal text-muted-foreground">
          {email}
        </DropdownMenuLabel>
        <DropdownMenuSeparator />
        {/* `onClick`, not Radix's `onSelect`. Base UI's Menu.Item has no
            `onSelect`, and because the underlying element is a <div> the name
            is a valid DOM prop — so it type-checked, attached as a listener for
            the text-selection event, and Sign out did nothing at all. */}
        <DropdownMenuItem onClick={onSignOut}>
          <LogOut />
          Sign out
        </DropdownMenuItem>
        {/* Last, and ruled off from Sign out, so the one thing that cannot be
            undone is never the item next to the one people use every week. */}
        {onDeleteAccount ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={onDeleteAccount}>
              <Trash2 />
              Delete account…
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
