/**
 * Review's Proposals tab: fixes to scan drafts and changes to published
 * shabads, each shown as exactly what it changes — one line for a raag,
 * the seconds an edge moved for a re-cut — so a reviewer judges the change,
 * not the whole row again.
 *
 * A reviewer approves or rejects. Everyone else who tags sees every one
 * waiting, so nobody fixes again what is already in review, and takes back
 * their own. Who proposed it is not shown (open_proposals leaves it out):
 * profiles are private to their owner (authz.sql), and the change is what
 * is being judged.
 */
import {
  decideProposal,
  proposalBase,
  proposalNext,
  useOpenProposals,
  withdrawProposal,
  type ReviewProposal,
} from '@kp/api';
import { FIX_EDGE_SECONDS, isRealFix, proposalChanges, type ProposalChange } from '@kp/core';
import { Badge } from '@kp/ui/badge';
import { Button } from '@kp/ui/button';
import { useQueryClient } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';
import { Check, Undo2, X } from 'lucide-react';
import { useState } from 'react';

import { LoadStatus } from '~/components/LoadStatus';
import { supabase } from '~/lib/supabase';
import { clock } from '~/lib/utils';

const KIND_LABEL: Record<ReviewProposal['kind'], string> = {
  scan_fix: 'Fix',
  scan_ok: 'Looks right',
  scan_wrong: 'Not a shabad',
  change: 'Change',
};

function describe(c: ProposalChange, p: ReviewProposal): string {
  switch (c.field) {
    case 'start':
    case 'end': {
      const way = c.by < 0 ? 'earlier' : 'later';
      const label = c.field === 'start' ? 'Start' : 'End';
      return `${label}: ${clock(c.from)} → ${clock(c.to)} (${Math.abs(c.by).toFixed(1)} s ${way})`;
    }
    case 'shabad':
      return `Shabad: ${p.base_name} → ${p.name ?? '?'}`;
    case 'line':
      return `Main line: ${p.base_name} → ${p.name ?? '?'}`;
    case 'name':
      // A new shabad or line renames the row; said once, by the line above.
      return `Name: ${c.from ?? '—'} → ${c.to ?? '—'}`;
    case 'raag':
      return `Raag: ${c.from ?? '—'} → ${c.to ?? '—'}`;
    case 'taal':
      return `Taal: ${c.from ?? '—'} → ${c.to ?? '—'}`;
  }
}

export function ProposalList({ review, userId }: { review: boolean; userId: string }) {
  const query = useOpenProposals(supabase, Boolean(userId));
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);

  async function run(id: string, work: () => Promise<string | void>) {
    setBusy(id);
    setMessage(null);
    try {
      const outcome = await work();
      if (outcome === 'stale') {
        setMessage({
          text: 'That shabad changed after this was proposed, so it was marked out of date rather than applied.',
          error: false,
        });
      }
    } catch (failure) {
      setMessage({
        text: failure instanceof Error ? failure.message : 'That did not work.',
        error: true,
      });
    } finally {
      // A failure too: "already dealt with" means another reviewer got there
      // first, and the row must leave rather than repeat the error per press.
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['pending'] }),
        queryClient.invalidateQueries({ queryKey: ['recordings'] }),
        queryClient.invalidateQueries({ queryKey: ['renditions'] }),
        queryClient.invalidateQueries({ queryKey: ['scan-request'] }),
      ]);
      setBusy(null);
    }
  }

  const items = query.data ?? [];
  /** How many open proposals each rendition has here: a decision on one ends the others. */
  const onSame = new Map<string, number>();
  for (const p of items) onSame.set(p.rendition_id, (onSame.get(p.rendition_id) ?? 0) + 1);

  return (
    <>
      {message ? (
        <p
          role={message.error ? 'alert' : 'status'}
          className={message.error ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}
        >
          {message.text}
        </p>
      ) : null}
      <LoadStatus what="the proposals" queries={[query]} />
      {query.data !== undefined && !items.length ? (
        <p className="rounded-lg border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">
          {review
            ? 'No fixes or changes waiting.'
            : 'Nothing waiting. Fix a scan suggestion, or suggest a change to a published shabad, from its recording.'}
        </p>
      ) : null}
      <div className="flex flex-col gap-0.5">
        {items.map((p) => {
          const base = proposalBase(p);
          const next = proposalNext(p);
          const changes = proposalChanges(base, next);
          const r = p.renditions;
          // As the database will decide it, so the reviewer knows what their
          // approval does to someone's ladder.
          const edits = p.kind === 'scan_fix' || p.kind === 'change';
          const ownTag = p.ownTag === true;
          const earns = edits && !ownTag && !p.creditedBefore && isRealFix(base, next);
          const mine = p.mine;
          return (
            <div
              key={p.id}
              className="flex flex-wrap items-start gap-3 rounded-lg px-3 py-2 hover:bg-accent/50"
            >
              <div className="min-w-0 grow basis-60">
                <div className="flex items-center gap-2">
                  <Badge variant="secondary" className="shrink-0">
                    {KIND_LABEL[p.kind]}
                  </Badge>
                  {r ? (
                    <Link
                      to="/tag/$id"
                      params={{ id: r.track_id }}
                      search={{ rendition: r.id }}
                      className="block w-fit max-w-full truncate text-sm hover:underline"
                    >
                      {p.base_name}
                    </Link>
                  ) : (
                    <span className="truncate text-sm">{p.base_name}</span>
                  )}
                </div>
                <p className="truncate text-xs text-muted-foreground">
                  {r?.tracks?.artist_dir ?? 'Unknown'}
                  {r?.tracks?.date ? ` · ${r.tracks.date}` : ''}
                  {` · ${clock(p.base_start)}–${clock(p.base_end)}`}
                  {p.base_status === 'published' ? ' · published' : ' · scan suggestion'}
                </p>
                {changes.length ? (
                  <ul className="mt-1 space-y-0.5 text-xs">
                    {changes
                      // A new shabad or line renames the row: said once.
                      .filter(
                        (c) =>
                          c.field !== 'name' ||
                          !changes.some((o) => o.field === 'shabad' || o.field === 'line')
                      )
                      .map((c) => (
                        <li key={c.field}>{describe(c, p)}</li>
                      ))}
                  </ul>
                ) : null}
                <p className="mt-1 text-[11px] text-muted-foreground">
                  {[
                    p.kind === 'scan_wrong'
                      ? 'Approving deletes the draft, and the scanner learns from it'
                      : null,
                    (onSame.get(p.rendition_id) ?? 0) > 1
                      ? `${(onSame.get(p.rendition_id) ?? 1) - 1} more waiting on this one: deciding this ends ${
                          (onSame.get(p.rendition_id) ?? 1) - 1 > 1 ? 'them' : 'it'
                        }`
                      : null,
                    p.kind === 'scan_ok' ? 'Approving publishes it as the scanner cut it' : null,
                    !p.heard ? 'Edge not played before sending' : null,
                    // The reason given is the one the database applies first.
                    !review || !edits
                      ? null
                      : earns
                        ? 'Counts toward their trust ladder if approved'
                        : ownTag
                          ? 'No ladder credit: their own tag'
                          : p.creditedBefore
                            ? 'No ladder credit: already credited for this one'
                            : base.start === next.start && base.end === next.end
                              ? 'No ladder credit: a name, line, raag or taal'
                              : `No ladder credit: edges moved under ${FIX_EDGE_SECONDS} s, same shabad`,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {review ? (
                  <>
                    <Button
                      size="sm"
                      disabled={busy === p.id}
                      onClick={() => void run(p.id, () => decideProposal(supabase, p.id, true))}
                    >
                      <Check />
                      Approve
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={busy === p.id}
                      className="text-muted-foreground"
                      onClick={() => void run(p.id, () => decideProposal(supabase, p.id, false))}
                    >
                      <X />
                      Reject
                    </Button>
                  </>
                ) : mine ? (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy === p.id}
                    className="text-muted-foreground"
                    onClick={() => void run(p.id, () => withdrawProposal(supabase, p.id))}
                  >
                    <Undo2 />
                    Withdraw
                  </Button>
                ) : null}
              </div>
            </div>
          );
        })}
      </div>
    </>
  );
}
