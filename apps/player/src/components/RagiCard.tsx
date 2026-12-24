/** A ragi as a round portrait and a name — the directory, a shelf, search. */
import type { Artist } from '@kp/api';
import { HOME_COPY } from '@kp/core';
import { CarouselItem } from '@kp/ui/carousel';
import { Link } from '@tanstack/react-router';
import type { ReactNode } from 'react';

import { ArtTile } from '~/components/ArtTile';
import { CarouselShelf } from '~/components/Shelf';
import { artistPhotoUrl } from '~/lib/supabase';

export function RagiCard({ artist }: { artist: Artist }) {
  const name = artist.display_name ?? artist.name;
  return (
    <Link
      to="/ragis/$name"
      params={{ name: artist.name }}
      className="flex flex-col items-center gap-2 rounded-xl p-3 text-center hover:bg-accent/50"
    >
      <ArtTile
        name={name}
        src={artistPhotoUrl(artist.photo_path)}
        rounded="full"
        className="size-20 text-2xl"
      />
      <span className="line-clamp-2 text-sm">{name}</span>
    </Link>
  );
}

/** The Ragis shelf: round photos, sooner told apart than names are. */
export function RagiShelf({
  artists,
  action,
  onPick,
}: {
  artists: Artist[];
  action?: ReactNode;
  onPick?: () => void;
}) {
  return (
    <CarouselShelf title={HOME_COPY.ragis.title} action={action} className="-ml-2">
      {artists.map((artist) => {
        const name = artist.display_name ?? artist.name;
        return (
          <CarouselItem key={artist.name} className="basis-auto pl-2">
            <Link
              to="/ragis/$name"
              params={{ name: artist.name }}
              onClick={onPick}
              className="flex w-[92px] flex-col items-center gap-2 rounded-xl py-1 text-center hover:opacity-80"
            >
              <ArtTile
                name={name}
                src={artistPhotoUrl(artist.photo_path)}
                rounded="full"
                className="size-[84px] text-2xl"
              />
              <span className="line-clamp-2 text-xs leading-4">{name}</span>
            </Link>
          </CarouselItem>
        );
      })}
    </CarouselShelf>
  );
}
