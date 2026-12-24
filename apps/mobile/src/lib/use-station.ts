/**
 * One station's state and its tap, for every card that plays a broadcast —
 * Home's live card and Radio's list were copies, and drifted: Home's always
 * showed Play and restarted the stream on a second tap.
 */
import { stationPlayable, type Station } from '@kp/core';

import { usePlayable } from './player';

export function useStation(station: Station) {
  const { isCurrent, playing, starting, press } = usePlayable(stationPlayable(station));
  return {
    isCurrent,
    /** On air: the card draws Pause. */
    onAir: playing,
    connecting: starting,
    onPress: press,
  };
}
