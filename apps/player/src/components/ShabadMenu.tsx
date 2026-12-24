/**
 * A shabad's menu: from its row, queue it, save it, file it; from the player, share it
 * or file it.
 *
 * The playlist submenu reads the already-loaded list rather than fetching —
 * one request per visible row is what a naive version costs.
 */
import { usePlaylistMutations, usePlaylists } from '@kp/api';
import type { Playable } from '@kp/core';
import { Button } from '@kp/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@kp/ui/dropdown-menu';
import { Heart, ListPlus, MoreHorizontal, Plus, Share2, Users } from 'lucide-react';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { toast } from 'sonner';

import { useSession } from '~/lib/session';
import { supabase } from '~/lib/supabase';
import { playerActions, playerStore } from '~/lib/player';
import { shareRendition } from '~/lib/share';

export function ShabadMenu({
  item: given,
  name,
  inPlayer = false,
  className,
}: {
  item: Playable;
  /** What its row goes by: the shabad, or the ragi on a page that is all one shabad. */
  name: string;
  /**
   * For what is playing, as in the app: the player has a heart of its own, and Add to
   * queue would line up again what is already on.
   */
  inPlayer?: boolean;
  className?: string;
}) {
  const navigate = useNavigate();
  const { userId, favorites, prompt, openNewPlaylist } = useSession();
  // The one it was opened for, until it closes. The player moves on by itself, and a
  // shabad that ended while a playlist was being picked would have filed the next one.
  const [opened, setOpened] = useState<Playable | null>(null);
  const item = opened ?? given;
  // Read out here so the menu item's handler closes over a string rather than
  // a property TypeScript will not narrow inside a callback.
  const artist = item.artist;
  const playlists = usePlaylists(supabase, Boolean(userId));
  const { addItem } = usePlaylistMutations(supabase, userId);

  const saved = favorites.has(item.id);
  const lists = playlists.data ?? [];

  function share() {
    // Read at the tap, not subscribed to: the position changes ten times a second. From
    // there if this is still the one playing, so the link opens on the same line.
    const { current, position } = playerStore.getState();
    void shareRendition(item, current?.id === item.id ? position : 0);
  }

  return (
    <DropdownMenu onOpenChange={(open) => setOpened(open ? given : null)}>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={`More for ${name}`}
            className={className}
          />
        }
      >
        <MoreHorizontal />
      </DropdownMenuTrigger>

      <DropdownMenuContent align="end" className="w-56">
        {inPlayer ? (
          <DropdownMenuItem onClick={share}>
            <Share2 />
            Share
          </DropdownMenuItem>
        ) : (
          <>
            {/* The row itself plays, so this is where the ragi went: naming them in
                the menu costs a tap, and it costs it to the person who wants the
                ragi rather than to everybody who wants the shabad.
                `artist` and not `subtitle`, because the route keys on the stored
                name while the display name is the one worth reading. */}
            {artist ? (
              <DropdownMenuItem
                onClick={() => void navigate({ to: '/ragis/$name', params: { name: artist } })}
              >
                <Users />
                View ragi
              </DropdownMenuItem>
            ) : null}

            <DropdownMenuItem onClick={() => playerActions.addToQueue(item)}>
              <ListPlus />
              Add to queue
            </DropdownMenuItem>

            <DropdownMenuItem onClick={() => favorites.toggle(item.id)}>
              <Heart />
              {saved ? 'Remove from saved' : 'Save'}
            </DropdownMenuItem>
          </>
        )}

        <DropdownMenuSeparator />
        <DropdownMenuLabel className="font-normal text-muted-foreground">
          Add to playlist
        </DropdownMenuLabel>

        {!userId ? (
          // Asking for a sign-in beats a create form that would only fail at
          // the insert — playlists are account-only by design.
          <DropdownMenuItem onClick={prompt}>Sign in to use playlists</DropdownMenuItem>
        ) : (
          <>
            {lists.map((playlist) => (
              <DropdownMenuItem
                key={playlist.id}
                onClick={() => {
                  void addItem
                    .mutateAsync({ playlistId: playlist.id, renditionId: item.id })
                    .then((inserted) =>
                      toast.success(
                        inserted ? `Added to ${playlist.name}` : `Already in ${playlist.name}`
                      )
                    )
                    .catch(() => toast.error('Could not add to that playlist'));
                }}
              >
                {playlist.name}
              </DropdownMenuItem>
            ))}
            <DropdownMenuItem onClick={() => openNewPlaylist({ id: item.id, name: item.title })}>
              <Plus />
              New playlist…
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
