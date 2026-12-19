import * as alphaTab from '@coderline/alphatab';
import { SongsterrExportFile } from './songsterrJson';

interface TimedLyricCue {
  tick: number;
  text: string;
}

const nativeVocalLyricsCache = new WeakMap<alphaTab.model.Score, TimedLyricCue[]>();

function sanitizeSongsterrLyricText(raw: string): string {
  return raw
    .replace(/\u00a0/g, ' ')
    .replace(/\r\n/g, '\n')
    .replace(/[ \t]+\+[ \t]+/g, '+')
    .replace(/[ \t]+/g, ' ')
    .trim();
}

function getBeatAbsoluteTick(beat: alphaTab.model.Beat): number {
  const barStart = beat.voice?.bar?.masterBar?.start ?? 0;
  return barStart + (beat.playbackStart || 0);
}

/**
 * Checks whether either the alphaTab score already has beat lyrics OR the Songsterr JSON carries non-empty newLyrics.
 */
export function hasAvailableLyrics(
  score: alphaTab.model.Score | null,
  songJson?: SongsterrExportFile | null
): boolean {
  if (songJson?.tracks?.length) {
    const jsonHas = songJson.tracks.some(
      (t) =>
        Array.isArray(t.newLyrics) &&
        t.newLyrics.some(
          (l) => typeof l?.text === 'string' && l.text.replace(/\u00a0/g, '').trim().length > 0
        )
    );
    if (jsonHas) return true;
  }
  if (!score) return false;
  if (nativeVocalLyricsCache.has(score) && (nativeVocalLyricsCache.get(score)?.length ?? 0) > 0) {
    return true;
  }
  for (const track of score.tracks) {
    for (const staff of track.staves) {
      for (const bar of staff.bars) {
        for (const voice of bar.voices) {
          for (const beat of voice.beats) {
            if (beat.lyrics && beat.lyrics.some((l) => l && l.trim().length > 0)) {
              return true;
            }
          }
        }
      }
    }
  }
  return false;
}

/**
 * Applies native Songsterr/GP lyrics onto vocal tracks and extracts a tick-indexed cue list
 * so lyrics can also be projected cleanly onto solo Bass / Guitar staves when vocals are hidden.
 */
export function hydrateScoreLyricsFromSongJson(
  score: alphaTab.model.Score,
  songJson?: SongsterrExportFile | null
): TimedLyricCue[] {
  const existingCached = nativeVocalLyricsCache.get(score);
  if (existingCached && !songJson) {
    return existingCached;
  }

  // First, apply Songsterr newLyrics to matching tracks (especially vocal tracks)
  if (songJson?.tracks?.length) {
    songJson.tracks.forEach((srcTrack, ti) => {
      const targetTrack = score.tracks[ti];
      if (!targetTrack || !Array.isArray(srcTrack.newLyrics)) return;

      const nonEmptyLines = srcTrack.newLyrics
        .map((entry) => ({
          startBar: Math.max(0, (entry?.offset ?? 1) - 1),
          text: typeof entry?.text === 'string' ? sanitizeSongsterrLyricText(entry.text) : '',
        }))
        .filter((entry) => entry.text.length > 0);

      if (nonEmptyLines.length === 0) return;

      // Primary line first so alphaTab renders compact, readable lyrics without empty rows
      const primary = nonEmptyLines[0];
      const lyricModel = new alphaTab.model.Lyrics();
      lyricModel.startBar = primary.startBar;
      lyricModel.text = primary.text;

      try {
        targetTrack.applyLyrics([lyricModel]);
      } catch {
        // Ignore malformed lyrics line
      }
    });
  }

  // Collect timed cues from the richest track carrying beat lyrics (prefer vocal tracks)
  let bestCues: TimedLyricCue[] = [];
  let bestScore = -1;

  for (const track of score.tracks) {
    const cues: TimedLyricCue[] = [];
    for (const staff of track.staves) {
      for (const bar of staff.bars) {
        const voice = bar.voices[0];
        if (!voice) continue;
        for (const beat of voice.beats) {
          const line = beat.lyrics?.find((l) => typeof l === 'string' && l.trim().length > 0);
          if (!line) continue;
          const clean = line.trim();
          if (clean === '-' || clean === '--') continue;
          cues.push({ tick: getBeatAbsoluteTick(beat), text: clean });
        }
      }
    }
    if (cues.length === 0) continue;
    const isVocal = /vocal|voice|chant|sing|telefunken/i.test(track.name || '');
    const rank = cues.length + (isVocal ? 10000 : 0);
    if (rank > bestScore) {
      bestScore = rank;
      bestCues = cues;
    }
  }

  // Tag cues with the source track indexes that already hold native lyrics
  nativeVocalLyricsCache.set(score, bestCues);
  return bestCues;
}

/**
 * Returns true if the given track originally held vocal/native lyrics (detected via name or songJson).
 */
function getNativeLyricTrackIndexes(
  score: alphaTab.model.Score,
  songJson?: SongsterrExportFile | null
): Set<number> {
  const result = new Set<number>();
  if (songJson?.tracks?.length) {
    songJson.tracks.forEach((t, i) => {
      if (
        Array.isArray(t.newLyrics) &&
        t.newLyrics.some(
          (l) => typeof l?.text === 'string' && l.text.replace(/\u00a0/g, '').trim().length > 0
        )
      ) {
        result.add(i);
      }
    });
  }
  if (result.size === 0) {
    for (const track of score.tracks) {
      const hasAny = track.staves[0]?.bars.some((b) =>
        b.voices[0]?.beats.some((bt) => bt.lyrics && bt.lyrics.some((l) => l && l.trim().length > 0))
      );
      if (hasAny) {
        result.add(track.index);
      }
    }
  }
  return result;
}

// Keep a backup of original beat lyrics per track so toggling/switching modes never loses them
const originalTrackBeatLyrics = new WeakMap<
  alphaTab.model.Score,
  Map<number, Map<alphaTab.model.Beat, string[]>>
>();

function backupOriginalLyrics(score: alphaTab.model.Score): void {
  if (originalTrackBeatLyrics.has(score)) return;
  const byTrack = new Map<number, Map<alphaTab.model.Beat, string[]>>();
  for (const track of score.tracks) {
    const beatMap = new Map<alphaTab.model.Beat, string[]>();
    for (const staff of track.staves) {
      for (const bar of staff.bars) {
        for (const voice of bar.voices) {
          for (const beat of voice.beats) {
            if (beat.lyrics && beat.lyrics.length > 0) {
              beatMap.set(beat, [...beat.lyrics]);
            }
          }
        }
      }
    }
    if (beatMap.size > 0) {
      byTrack.set(track.index, beatMap);
    }
  }
  originalTrackBeatLyrics.set(score, byTrack);
}

/**
 * Synchronizes lyrics display on the alphaTab score:
 * - When `showLyrics` is false, hides lyrics on all tracks.
 * - When a vocal/lyric track is already visible, shows its native lyrics cleanly.
 * - When viewing solo Bass / Guitar / Drums (no vocal track visible), projects lyrics onto the
 *   topmost visible track aligned to the nearest beat tick so you still see lyrics in small print.
 */
export function applyScoreLyricsVisibility(
  score: alphaTab.model.Score,
  visibleTrackIndexes: number[],
  showLyrics: boolean,
  songJson?: SongsterrExportFile | null
): boolean {
  const cues = hydrateScoreLyricsFromSongJson(score, songJson);
  backupOriginalLyrics(score);
  const backups = originalTrackBeatLyrics.get(score)!;
  const nativeTracks = getNativeLyricTrackIndexes(score, songJson);

  // Clear all current beat lyrics before applying desired state
  for (const track of score.tracks) {
    for (const staff of track.staves) {
      for (const bar of staff.bars) {
        for (const voice of bar.voices) {
          for (const beat of voice.beats) {
            beat.lyrics = null;
          }
        }
      }
    }
  }

  if (!showLyrics || (cues.length === 0 && backups.size === 0)) {
    return cues.length > 0;
  }

  const anyNativeVisible = visibleTrackIndexes.some((idx) => nativeTracks.has(idx));
  if (anyNativeVisible) {
    // Restore original vocal lyrics only on visible native tracks (avoid cluttering every instrument)
    for (const idx of visibleTrackIndexes) {
      const beatMap = backups.get(idx);
      if (!beatMap) continue;
      beatMap.forEach((lines, beat) => {
        const firstLine = lines.find((l) => l && l.trim().length > 0);
        if (firstLine) {
          beat.lyrics = [firstLine];
        }
      });
    }
    return true;
  }

  // Otherwise project onto the topmost visible track (e.g. Bass or Guitar in solo practice mode)
  const targetIdx = visibleTrackIndexes[0];
  const targetTrack = targetIdx !== undefined ? score.tracks[targetIdx] : undefined;
  const staff = targetTrack?.staves[0];
  if (!staff || cues.length === 0) return cues.length > 0;

  const targetBeats: Array<{ tick: number; beat: alphaTab.model.Beat }> = [];
  for (const bar of staff.bars) {
    const voice = bar.voices[0];
    if (!voice) continue;
    for (const beat of voice.beats) {
      if (beat.isEmpty) continue;
      targetBeats.push({ tick: getBeatAbsoluteTick(beat), beat });
    }
  }
  if (targetBeats.length === 0) return cues.length > 0;

  // Binary search closest beat for each vocal lyric syllable (preferring exact or slightly earlier beat)
  const syllablesByBeat = new Map<alphaTab.model.Beat, string[]>();
  for (const cue of cues) {
    let low = 0;
    let high = targetBeats.length - 1;
    let best = 0;
    while (low <= high) {
      const mid = (low + high) >> 1;
      if (targetBeats[mid].tick <= cue.tick) {
        best = mid;
        low = mid + 1;
      } else {
        high = mid - 1;
      }
    }
    // Check if the next beat is much closer
    if (best + 1 < targetBeats.length) {
      const dCurr = Math.abs(cue.tick - targetBeats[best].tick);
      const dNext = Math.abs(targetBeats[best + 1].tick - cue.tick);
      if (dNext < dCurr && dNext <= 240) {
        best = best + 1;
      }
    }
    const targetBeat = targetBeats[best].beat;
    const list = syllablesByBeat.get(targetBeat) ?? [];
    // Keep line tidy if multiple rapid vocal syllables land on one longer bass note
    const formatted = cue.text.endsWith('-') ? cue.text : `${cue.text}`;
    list.push(formatted);
    syllablesByBeat.set(targetBeat, list);
  }

  syllablesByBeat.forEach((parts, beat) => {
    // Merge hyphenated syllables on the same beat cleanly ("to-" + "geth-" + "er" -> "to-geth-er")
    let merged = '';
    for (const part of parts) {
      if (!merged) {
        merged = part;
      } else if (merged.endsWith('-')) {
        merged = `${merged}${part}`;
      } else {
        merged = `${merged} ${part}`;
      }
    }
    if (merged.trim()) {
      beat.lyrics = [merged.trim()];
    }
  });

  return true;
}
