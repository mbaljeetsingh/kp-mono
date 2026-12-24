/**
 * Save it, queue it, file it.
 *
 * A sheet rather than a menu: a phone has no hover and no right-click, and a
 * long-press onto a list of targets is the gesture every music app already
 * taught people. It reads the already-loaded playlists rather than fetching —
 * one request per visible row is what a naive version costs.
 */
import { usePlaylistMutations, usePlaylists } from '@kp/api';
import type { Playable } from '@kp/core';
import { useRouter } from 'expo-router';
import {
  CircleCheck,
  Download,
  Heart,
  ListPlus,
  Plus,
  Share2,
  Users,
  X,
} from 'lucide-react-native';
import { useEffect, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
} from 'react-native';

import { Input } from '@kp/ui-native/input';

import { ShabadTitle } from '~/components/ShabadTitle';
import {
  canDownload,
  downloadRendition,
  removeDownload,
  useDownloads,
  useIsDownloading,
} from '~/lib/downloads';
import { useIsOnline } from '~/lib/network';
import { playerActions, playerStore } from '~/lib/player';
import { useSession } from '~/lib/session';
import { supabase } from '~/lib/supabase';
import { shareRendition } from '~/lib/share';
import { useColors } from '~/lib/theme';
import { useOpenRagi } from '~/lib/use-open-ragi';

/** After the sheet has gone: iOS drops an alert raised while a modal is still animating away. */
function sayAfterwards(text: string) {
  setTimeout(() => Alert.alert(text), 400);
}

/** The listener's playlists, or why there are none to show: an empty list reads as having none. */
type Lists = { id: string; name: string }[] | 'loading' | 'failed' | 'offline' | 'signed-out';

export function ShabadActions({
  item,
  open,
  onClose,
  inPlayer,
}: {
  item: Playable | null;
  open: boolean;
  onClose: () => void;
  /**
   * Over the full player, which has a heart and a way to the ragi of its own, and where
   * Add to queue would line up again what is already on.
   */
  inPlayer: boolean;
}) {
  const colors = useColors();
  const openRagi = useOpenRagi();
  const { favorites, userId, loading } = useSession();
  const online = useIsOnline();
  const playlists = usePlaylists(supabase, Boolean(userId));
  const { addItem, create } = usePlaylistMutations(supabase, userId);

  // Offline, a listener's session can fail to load, and that is not being signed out.
  const lists: Lists =
    (userId && playlists.data) ||
    (!online
      ? 'offline'
      : playlists.isError
        ? 'failed'
        : userId || loading
          ? 'loading'
          : 'signed-out');

  // Home and Search give way to a notice when the connection drops, and this sheet goes
  // with them. Left open in their state, it came up again by itself once back online.
  useEffect(() => onClose, [onClose]);

  if (!item) return null;
  return (
    <Sheet
      // Remounted per item, so a half-typed playlist name does not carry over.
      key={item.id}
      item={item}
      open={open}
      onClose={onClose}
      inPlayer={inPlayer}
      saved={favorites.has(item.id)}
      onToggleSaved={() => favorites.toggle(item.id)}
      lists={lists}
      onRetryLists={() => void playlists.refetch()}
      addItem={addItem}
      create={create}
      openRagi={openRagi}
      colors={colors}
    />
  );
}

function Sheet({
  item,
  open,
  onClose,
  inPlayer,
  saved,
  onToggleSaved,
  lists,
  onRetryLists,
  addItem,
  create,
  openRagi,
  colors,
}: {
  item: Playable;
  open: boolean;
  onClose: () => void;
  inPlayer: boolean;
  saved: boolean;
  onToggleSaved: () => void;
  lists: Lists;
  onRetryLists: () => void;
  addItem: ReturnType<typeof usePlaylistMutations>['addItem'];
  create: ReturnType<typeof usePlaylistMutations>['create'];
  openRagi: ReturnType<typeof useOpenRagi>;
  colors: ReturnType<typeof useColors>;
}) {
  const router = useRouter();
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  /** Where the shabad was when Share was pressed, while the sheet gets out of the way. */
  const [shareAt, setShareAt] = useState<number | null>(null);
  const downloads = useDownloads();
  const downloading = useIsDownloading(item.id);
  const downloaded = downloads.ids.has(item.id);

  async function createAndAdd() {
    let playlist;
    try {
      playlist = await create.mutateAsync(name);
    } catch {
      Alert.alert('Could not create that playlist');
      return;
    }
    // Its own step: a failure here, said as "could not create", got the button pressed
    // again and made a second one.
    try {
      await addItem.mutateAsync({ playlistId: playlist.id, renditionId: item.id });
    } catch {
      setNaming(false);
      setName('');
      Alert.alert(`Created ${playlist.name}, but could not add this shabad to it`);
      return;
    }
    onClose();
    sayAfterwards(`Added to ${playlist.name}`);
  }

  async function download() {
    try {
      await downloadRendition(item);
    } catch (e) {
      Alert.alert('Could not download this shabad', e instanceof Error ? e.message : undefined);
    }
  }

  function share() {
    // From where it is now if this is the one playing, so the link opens on the same
    // line — as the web's share does.
    const s = playerStore.getState();
    const position = s.current?.id === item.id ? s.position : 0;
    if (Platform.OS === 'ios') {
      setShareAt(position);
      return;
    }
    void shareRendition(item, position);
    onClose();
  }

  // iOS opens the share sheet over whatever is on top. Over this one on its way out it
  // never appeared; and with this one left under it, a connection that dropped took this
  // away beneath the share sheet, and nothing in the app could be pressed again.
  function shareNow() {
    if (shareAt === null) return;
    void shareRendition(item, shareAt);
    onClose();
  }

  return (
    <Modal
      visible={open && shareAt === null}
      transparent
      animationType="slide"
      onRequestClose={onClose}
      onDismiss={shareNow}
    >
      {/* A Pressable is `accessible` unless told otherwise, and a screen reader takes
          all there is in one for a single button: with this one and the one inside it
          left so, nothing in the sheet could be reached on its own. TalkBack needs the
          second prop as well, or it stops on each of them first. */}
      <Pressable
        accessible={false}
        importantForAccessibility="no"
        className="flex-1 justify-end bg-black/50"
        onPress={onClose}
      >
        {/* The keyboard covered the name of a new playlist, and the button that makes
            it. Padding on the sheet itself, so its colour runs on behind the keys. */}
        <KeyboardAvoidingView behavior="padding" className="rounded-t-2xl bg-popover">
          {/* Stops a tap inside the sheet from dismissing it. */}
          <Pressable
            accessible={false}
            importantForAccessibility="no"
            className="pb-8 pt-2"
            onPress={() => {}}
          >
            <View className="flex-row items-center gap-2 px-4 pb-2">
              <View className="min-w-0 flex-1">
                <ShabadTitle item={item} className="text-foreground" />
              </View>
              <Pressable
                onPress={onClose}
                accessibilityLabel="Close"
                className="size-9 items-center justify-center"
              >
                <X size={18} color={colors.mutedForeground} />
              </Pressable>
            </View>

            {/* Only the name while a playlist is being named: over the keyboard on a small
                phone, the rest pushed the title and Close off the top of the screen. */}
            {inPlayer || naming ? null : (
              <>
                {/* A row plays when you press it, so the ragi's name in that row is
                    not a target — this is where it went. The same door the web's row
                    menu carries, for the same reason. */}
                {item.artist ? (
                  <Pressable
                    onPress={() => {
                      onClose();
                      openRagi(item.artist ?? '');
                    }}
                    className="flex-row items-center gap-3 px-4 py-3 active:bg-accent"
                  >
                    <Users size={18} color={colors.foreground} />
                    <Text className="text-foreground">View ragi</Text>
                  </Pressable>
                ) : null}

                <Pressable
                  onPress={() => {
                    onToggleSaved();
                    onClose();
                  }}
                  className="flex-row items-center gap-3 px-4 py-3 active:bg-accent"
                >
                  <Heart
                    size={18}
                    color={saved ? colors.primary : colors.foreground}
                    fill={saved ? colors.primary : 'transparent'}
                  />
                  <Text className="text-foreground">{saved ? 'Remove from saved' : 'Save'}</Text>
                </Pressable>

                <Pressable
                  onPress={() => {
                    playerActions.addToQueue(item);
                    onClose();
                  }}
                  className="flex-row items-center gap-3 px-4 py-3 active:bg-accent"
                >
                  <ListPlus size={18} color={colors.foreground} />
                  <Text className="text-foreground">Add to queue</Text>
                </Pressable>
              </>
            )}

            {/* Stays open while it fetches: the row is what says it is working,
                and a shabad takes a moment on the connections this is for. */}
            {canDownload(item) && !naming ? (
              <Pressable
                disabled={downloading}
                onPress={() => (downloaded ? removeDownload(item.id) : void download())}
                className="flex-row items-center gap-3 px-4 py-3 active:bg-accent"
              >
                {downloaded ? (
                  <CircleCheck size={18} color={colors.primary} />
                ) : (
                  <Download size={18} color={colors.foreground} />
                )}
                <Text className="text-foreground">
                  {downloading ? 'Downloading…' : downloaded ? 'Remove download' : 'Download'}
                </Text>
              </Pressable>
            ) : null}

            {naming ? null : (
              <Pressable
                onPress={share}
                className="flex-row items-center gap-3 px-4 py-3 active:bg-accent"
              >
                <Share2 size={18} color={colors.foreground} />
                <Text className="text-foreground">Share</Text>
              </Pressable>
            )}

            <Text className="px-4 pb-1 pt-3 text-xs text-muted-foreground">Add to playlist</Text>

            {lists === 'signed-out' ? (
              // Asking for a sign-in beats a list that would only fail at the
              // insert — playlists are account-only by design.
              <Pressable
                onPress={() => {
                  onClose();
                  // The route, not the session's `prompt()`. That flag opens the
                  // web app's AuthDialog; nothing on this side renders it, so
                  // this button closed the sheet and did nothing at all.
                  router.push('/sign-in');
                }}
                className="px-4 py-3 active:bg-accent"
              >
                <Text className="text-primary">Sign in to use playlists</Text>
              </Pressable>
            ) : lists === 'offline' ? (
              <Text className="px-4 py-3 text-muted-foreground">Playlists need a connection.</Text>
            ) : (
              // Or, with the keyboard up, the first tap on the button only puts it down.
              <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 220 }}>
                {/* New and add in one step, as the web's menu does: making the
                    listener leave, create, and come back is three trips for one. */}
                {naming ? (
                  <View className="gap-2 px-4 py-2">
                    <Input
                      value={name}
                      onChangeText={setName}
                      autoFocus
                      maxLength={120}
                      placeholder="Playlist name"
                      placeholderTextColor={colors.mutedForeground}
                      className="h-11"
                    />
                    <Pressable
                      disabled={!name.trim() || create.isPending || addItem.isPending}
                      onPress={() => void createAndAdd()}
                      className="items-center rounded-lg bg-primary py-2.5 active:opacity-80"
                    >
                      <Text className="font-medium text-primary-foreground">Create and add</Text>
                    </Pressable>
                  </View>
                ) : (
                  <Pressable
                    onPress={() => setNaming(true)}
                    className="flex-row items-center gap-3 px-4 py-3 active:bg-accent"
                  >
                    <Plus size={18} color={colors.primary} />
                    <Text className="text-primary">New playlist…</Text>
                  </Pressable>
                )}
                {lists === 'loading' ? (
                  <Text className="px-4 py-3 text-muted-foreground">Loading your playlists…</Text>
                ) : lists === 'failed' ? (
                  <Pressable onPress={onRetryLists} className="px-4 py-3 active:bg-accent">
                    <Text className="text-destructive">
                      Could not load your playlists. Tap to try again.
                    </Text>
                  </Pressable>
                ) : (
                  lists.map((playlist) => (
                    <Pressable
                      key={playlist.id}
                      onPress={() => {
                        void addItem
                          .mutateAsync({
                            playlistId: playlist.id,
                            renditionId: item.id,
                          })
                          .then((inserted) =>
                            sayAfterwards(
                              inserted ? `Added to ${playlist.name}` : `Already in ${playlist.name}`
                            )
                          )
                          .catch(() => sayAfterwards('Could not add to that playlist'));
                        onClose();
                      }}
                      className="flex-row items-center gap-3 px-4 py-3 active:bg-accent"
                    >
                      <ListPlus size={18} color={colors.mutedForeground} />
                      <Text className="text-foreground">{playlist.name}</Text>
                    </Pressable>
                  ))
                )}
              </ScrollView>
            )}
          </Pressable>
        </KeyboardAvoidingView>
      </Pressable>
    </Modal>
  );
}
