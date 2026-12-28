import { Capacitor } from '@capacitor/core';
import { AudioPlayer } from '@mediagrid/capacitor-native-audio';

/**
 * Native background audio for the Bible in a Year episodes.
 *
 * On a native iOS/Android build that includes @mediagrid/capacitor-native-audio,
 * playback goes through AVPlayer (iOS) / Media3 ExoPlayer + MediaSessionService
 * (Android), so audio keeps playing when the app is backgrounded or the screen is
 * locked, and the OS shows Now Playing / media notification controls.
 *
 * Web browsers and older installed app builds (which don't ship the plugin) keep
 * using the HTML5 <audio> element instead; see isNativeBackgroundAudioAvailable().
 */

const AUDIO_ID = 'bible-in-a-year';

export interface NativeAudioTrack {
  url: string;
  title: string;
  artist: string;
  album: string;
  artworkUrl: string;
}

export type NativeAudioStatus = 'playing' | 'paused' | 'stopped';

export interface NativeAudioEvents {
  onReady?: () => void;
  onEnded?: () => void;
  /** Fired when playback changes, including from the lock screen / notification controls. */
  onStatusChange?: (status: NativeAudioStatus) => void;
}

/** True only inside a native app binary that has the background audio plugin built in. */
export function isNativeBackgroundAudioAvailable(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable('AudioPlayer');
  } catch {
    return false;
  }
}

let created = false;
let loadedUrl: string | null = null;
let events: NativeAudioEvents = {};
// Serialize native calls so quick day/language switches can't interleave create/destroy.
let queue: Promise<unknown> = Promise.resolve();

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.catch(() => undefined);
  return run;
}

export function setNativeAudioEvents(next: NativeAudioEvents): void {
  events = next;
}

async function createPlayer(track: NativeAudioTrack): Promise<void> {
  await AudioPlayer.create({
    audioId: AUDIO_ID,
    audioSource: track.url,
    friendlyTitle: track.title,
    artistName: track.artist,
    albumTitle: track.album,
    artworkSource: track.artworkUrl,
    useForNotification: true,
    isBackgroundMusic: false,
    showSeekBackward: true,
    showSeekForward: true,
    seekBackwardTime: 15,
    seekForwardTime: 15,
  });
  created = true;
  loadedUrl = track.url;

  // Listeners must be registered before initialize().
  await AudioPlayer.onAudioReady({ audioId: AUDIO_ID }, () => { events.onReady?.(); });
  await AudioPlayer.onAudioEnd({ audioId: AUDIO_ID }, () => { events.onEnded?.(); });
  await AudioPlayer.onPlaybackStatusChange({ audioId: AUDIO_ID }, (result) => {
    events.onStatusChange?.(result.status);
  });
  await AudioPlayer.initialize({ audioId: AUDIO_ID });
}

async function destroyPlayer(): Promise<void> {
  if (!created) return;
  created = false;
  loadedUrl = null;
  try { await AudioPlayer.stop({ audioId: AUDIO_ID }); } catch { }
  try { await AudioPlayer.destroy({ audioId: AUDIO_ID }); } catch { }
}

/** Loads a track (creating the native player on first use). Does not start playback. */
export function loadNativeAudio(track: NativeAudioTrack): Promise<void> {
  return enqueue(async () => {
    try {
      if (!created) {
        await createPlayer(track);
        return;
      }
      if (loadedUrl !== track.url) {
        // Stop rather than pause: on iOS the plugin skips setting up the lock screen controls on the
        // next play() if the player was paused, e.g. after switching day/language before the first Play.
        try { await AudioPlayer.stop({ audioId: AUDIO_ID }); } catch { }
        await AudioPlayer.changeAudioSource({ audioId: AUDIO_ID, source: track.url });
        loadedUrl = track.url;
      }
      await AudioPlayer.changeMetadata({
        audioId: AUDIO_ID,
        friendlyTitle: track.title,
        artistName: track.artist,
        albumTitle: track.album,
        artworkSource: track.artworkUrl,
      });
    } catch (err) {
      // Don't leave a half-initialized player (and its OS controls) behind; the page falls back to HTML5.
      await destroyPlayer();
      throw err;
    }
  });
}

export function playNativeAudio(): Promise<void> {
  return enqueue(async () => {
    if (created) await AudioPlayer.play({ audioId: AUDIO_ID });
  });
}

export function pauseNativeAudio(): Promise<void> {
  return enqueue(async () => {
    if (created) await AudioPlayer.pause({ audioId: AUDIO_ID });
  });
}

export function seekNativeAudio(seconds: number): Promise<void> {
  return enqueue(async () => {
    if (!created) return;
    const target = Math.max(0, Math.floor(Number.isFinite(seconds) ? seconds : 0));
    await AudioPlayer.seek({ audioId: AUDIO_ID, timeInSeconds: target });
  });
}

export async function getNativeAudioPosition(): Promise<{ currentTime: number; duration: number; isPlaying: boolean } | null> {
  if (!created) return null;
  try {
    const [{ currentTime }, { duration }, { isPlaying }] = await Promise.all([
      AudioPlayer.getCurrentTime({ audioId: AUDIO_ID }),
      AudioPlayer.getDuration({ audioId: AUDIO_ID }),
      AudioPlayer.isPlaying({ audioId: AUDIO_ID }),
    ]);
    return {
      currentTime: Number.isFinite(currentTime) && currentTime > 0 ? currentTime : 0,
      duration: Number.isFinite(duration) && duration > 0 ? duration : 0,
      isPlaying,
    };
  } catch {
    return null;
  }
}

/** Stops playback and releases the native player and its OS controls. */
export function releaseNativeAudio(): Promise<void> {
  events = {};
  return enqueue(destroyPlayer);
}
