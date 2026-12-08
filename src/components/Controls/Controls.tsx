import React, { useState } from "react";
import { Badge, Button, Menu, Progress, Slider } from "@mantine/core";
import {
  formatTimestamp,
  isMobile, // self-host patch: mobile volume slider stretches to fill its line
  softWhite,
  WP_SEEK_STEP,
  WP_VOLUME_STEP,
} from "../../utils/utils";
import styles from "./Controls.module.css";
import { MetadataContext } from "../../MetadataContext";
import type { AudioTrackInfo } from "../../utils/clientTranscode";
import {
  IconPlayerPlayFilled,
  IconPlayerPauseFilled,
  IconRefresh,
  IconCheck,
  IconRepeat,
  IconBadgeCc,
  IconHeadphones,
  IconVolumeOff,
  IconVolume,
  IconTheater,
  IconMaximize,
  IconPlayerSkipForwardFilled,
} from "@tabler/icons-react";

interface ControlsProps {
  duration: number;
  video: string;
  paused: boolean;
  muted: boolean;
  volume: number;
  volumePos: number; // self-host patch
  subtitled: boolean;
  currentTime: number;
  disabled?: boolean;
  leaderTime?: number;
  isPauseDisabled?: boolean;
  playbackRate: number;
  roomPlaybackRate: number;
  isYouTube: boolean;
  isLiveStream: boolean;
  inFlow?: boolean; // self-host patch: render controls below the video (YouTube) instead of overlaying
  timeRanges: { start: number; end: number }[];
  loop: boolean;
  roomTogglePlay: () => void;
  roomSeek: (time: number) => void;
  roomSetPlaybackRate: (rate: number) => void;
  roomSetLoop: (loop: boolean) => void;
  localFullScreen: (fs: boolean) => void;
  localToggleMute: () => void;
  localSubtitleModal: () => void;
  localSeek: () => void;
  localSetVolume: (volume: number) => void;
  localSetSubtitleMode: (mode: TextTrackMode, lang?: string) => void;
  roomPlaylistPlay: (index: number) => void;
  playlist: PlaylistVideo[];
  /** Audio tracks of the file being converted on this device (only set when there's a choice to make) */
  audioTracks?: AudioTrackInfo[];
  audioTrackId?: number;
  localSetAudioTrack?: (id: number) => void;
}

// ─── WP: non-passive wheel helper ─────────────────────────────────────────
// Attaches a preventDefault wheel listener to a ref'd element. The handler is
// kept in a ref so the listener never goes stale between renders.
function useNonPassiveWheel(
  ref: React.RefObject<HTMLDivElement | null>,
  handler: (e: WheelEvent) => void,
) {
  const handlerRef = React.useRef(handler);
  React.useEffect(() => {
    handlerRef.current = handler;
  });
  React.useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const listener = (e: WheelEvent) => handlerRef.current(e);
    el.addEventListener("wheel", listener, { passive: false });
    return () => el.removeEventListener("wheel", listener);
  }, [ref]);
}

export const Controls = (props: ControlsProps) => {
  const [hoverState, setHoverState] = useState({
    hoverTimestamp: 0,
    hoverPos: 0,
  });
  const [showTimestamp, setShowTimestamp] = useState(false);
  // ─── WP: perceptual volume — slider position ≠ amplitude (position² applied in
  // localSetVolume); position lives in App state so remounts never reset it ───
  const volumeSliderRef = React.useRef<HTMLDivElement>(null);
  const volumePosRef = React.useRef(props.volumePos);
  // ─── WP: scroll the timeline = ±5s seek, synced to the whole room ───
  const seekBarRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    volumePosRef.current = props.volumePos;
  }, [props.volumePos]);
  useNonPassiveWheel(volumeSliderRef, (e) => {
    e.preventDefault();
    e.stopPropagation();
    const next = Math.min(
      1,
      Math.max(0, volumePosRef.current + (e.deltaY < 0 ? WP_VOLUME_STEP : -WP_VOLUME_STEP)),
    );
    props.localSetVolume(next);
  });
  const currentTimeRef = React.useRef(props.currentTime);
  React.useEffect(() => {
    currentTimeRef.current = props.currentTime;
  }, [props.currentTime]);
  useNonPassiveWheel(seekBarRef, (e) => {
    // self-host patch: no timeline seeking on live streams (YouTube live, Twitch,
    // Kick) — nothing to seek back to, use the Sync button to jump to the edge
    if (props.disabled || props.isLiveStream || !Number.isFinite(props.duration)) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    // read the CURRENT playback time from a ref — a value captured in the closure
    // would be stale (from whenever the effect last ran)
    const target = Math.min(
      Math.max(currentTimeRef.current + (e.deltaY < 0 ? WP_SEEK_STEP : -WP_SEEK_STEP), getStart()),
      getEnd(),
    );
    props.roomSeek(target);
  });
  const getEnd = () => props.duration;
  const getStart = () => 0;
  const getLength = () => getEnd() - getStart();
  const getCurrent = () => props.currentTime;
  const getPercent = () => (getCurrent() - getStart()) / getLength();
  // self-host patch: zeroTime (wall-clock mapping for live hover timestamps)
  // removed — live streams no longer show any timestamps, so nothing needs it
  const onMouseOver = () => {
    setShowTimestamp(true);
  };
  const onMouseOut = () => {
    setShowTimestamp(false);
  };
  const onMouseMove = (e: any) => {
    const rect = e.target.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const max = rect.width;
    const pct = x / max;
    // console.log(x, max);
    const target = getStart() + pct * getLength();
    // console.log(pct);
    if (pct >= 0) {
      setHoverState({ hoverTimestamp: target, hoverPos: pct });
    }
  };
  const {
    roomTogglePlay,
    roomSeek,
    localFullScreen,
    localToggleMute,
    localSubtitleModal,
    localSeek,
    currentTime,
    leaderTime,
    isPauseDisabled,
    disabled,
    subtitled,
    paused,
    muted,
    volume,
    isLiveStream,
    playlist,
    roomPlaylistPlay,
    timeRanges,
    roomSetPlaybackRate,
    roomPlaybackRate,
    inFlow, // self-host patch: render controls below the video (YouTube)
  } = props;
  // console.log(leaderTime, currentTime);
  const behindThreshold = 10;
  const behindTime =
    !isLiveStream && leaderTime && leaderTime < Infinity
      ? leaderTime - currentTime
      : getEnd() - getCurrent();
  const isBehind = behindTime > behindThreshold;
  const buffers = timeRanges.map(({ start, end }) => {
    const buffStartPct = (start / getLength()) * 100;
    const buffLengthPct = ((end - start) / getLength()) * 100;
    return (
      <div
        key={start}
        style={{
          position: "absolute",
          height: "8px",
          backgroundColor: "grey",
          left: buffStartPct + "%",
          width: buffLengthPct + "%",
          bottom: "0em",
          zIndex: 0,
          pointerEvents: "none",
        }}
      ></div>
    );
  });
  const playPauseProps = {
    onClick: () => {
      roomTogglePlay();
    },
    className: ` ${styles.action}`,
    disabled: disabled || isPauseDisabled,
  };
  return (
    <div
      className={inFlow ? styles.controls + " " + styles.controlsInFlow : styles.controls}
    >
      {paused ? (
        <IconPlayerPlayFilled {...playPauseProps} />
      ) : (
        <IconPlayerPauseFilled {...playPauseProps} />
      )}
      {playlist.length > 0 && (
        <IconPlayerSkipForwardFilled
          title="Skip to next"
          className={styles.action}
          onClick={() => roomPlaylistPlay(0)}
        />
      )}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          flexDirection: "column",
          position: "relative",
        }}
      >
        <Button
          size="compact-xs"
          color={isBehind ? "blue" : "grey"}
          title="Sync"
          onClick={() => {
            if (isLiveStream) {
              // in live case we want to seek the entire room to edge
              roomSeek(props.duration);
            } else {
              localSeek();
            }
          }}
        >
          Sync
        </Button>
        {/* <div style={{ position: 'absolute', fontSize: '6px', zIndex: -1 }}>
            {Math.max(Math.floor(behindTime), 0)}
          </div> */}
      </div>
      {/* self-host patch: live streams hide both timers — the LIVE badge is the only marker needed */}
      {!isLiveStream && (
        <div className={` ${styles.text}`}>
          {formatTimestamp(getCurrent())}
        </div>
      )}
      <Progress.Root
        ref={seekBarRef as any}
        radius="0px"
        onClick={(e: any) => {
          // self-host patch: no click-to-seek on live streams
          if (!disabled && !isLiveStream) {
            // Read the time from the click event
            if (e) {
              const rect = e.target.getBoundingClientRect();
              const x = e.clientX - rect.left;
              const max = rect.width;
              const pct = x / max;
              // roomseek operates on actual media element times, not timestamps
              // for DASH we set getStart() value to when stream started, so left side is 0 video time
              // even though it's not all seekable this makes the click to seek simple
              let target = getLength() * pct;
              roomSeek(target);
            }
          }
        }}
        onMouseOver={onMouseOver}
        onMouseOut={onMouseOut}
        onMouseMove={onMouseMove}
        style={{
          flexGrow: 1,
          marginTop: 0,
          marginBottom: 0,
          position: "relative",
          minWidth: "50px",
          overflow: "visible",
          // self-host patch: live timeline isn't clickable — don't show the pointer
          cursor: isLiveStream ? "default" : "pointer",
        }}
      >
        <Progress.Section
          style={{ pointerEvents: "none", zIndex: 1 }}
          // self-host patch: live streams show a solid full-width bar (like
          // YouTube's live bar) instead of a partial position fill
          value={isLiveStream ? 100 : getPercent() * 100}
        ></Progress.Section>
        {/* self-host patch: buffer chunks are meaningless on live — hidden */}
        {!isLiveStream && buffers}
        {/* {
            <div
              style={{
                position: 'absolute',
                bottom: '0px',
                left: `calc(${this.getPercent() * 100 + '% - 6px'})`,
                pointerEvents: 'none',
                width: '12px',
                height: '12px',
                transform:
                  this.getLength() < Infinity && showTimestamp
                    ? 'scale(1, 1)'
                    : 'scale(0, 0)',
                transition: '0.25s all',
                borderRadius: '50%',
                backgroundColor: '#54c8ff',
              }}
            ></div>
          } */}
        {/* self-host patch: no hover timestamp on live streams */}
        {!isLiveStream && getLength() < Infinity && showTimestamp && (
          <Badge
            style={{
              position: "absolute",
              bottom: "10px",
              left: `calc(${hoverState.hoverPos * 100 + "%"})`,
              transform: "translate(-50%)",
              display: "inline-block",
            }}
          >
            {/* self-host patch: badge only renders for non-live — show the plain video
                position (the old code passed zeroTime only for live, my live-timeline
                edit wrongly passed it unconditionally → VOD hover showed wall clock) */}
            {formatTimestamp(hoverState.hoverTimestamp)}
          </Badge>
        )}
      </Progress.Root>
      {/* self-host patch: live streams hide the end-time timer */}
      {!isLiveStream && (
        <div className={` ${styles.text}`}>{formatTimestamp(getEnd())}</div>
      )}
      {isLiveStream && (
        <Badge size="xs" color="red">
          LIVE
        </Badge>
      )}
      {
        <Menu disabled={disabled}>
          <Menu.Target>
            <div
              className={`${styles.text} ${styles.action}`}
              style={{
                backgroundColor: "rgba(100,100,100, 0.6)",
                fontSize: 10,
                borderRadius: "4px",
                padding: "2px",
              }}
            >
              {props.playbackRate?.toFixed(2)}x
            </div>
          </Menu.Target>
          <Menu.Dropdown>
            {[
              { key: "Auto", text: "Auto", value: 0 },
              { key: "0.25", text: "0.25x", value: 0.25 },
              { key: "0.5", text: "0.5x", value: 0.5 },
              // { key: '0.75', text: '0.75x', value: 0.75 },
              { key: "1", text: "1x", value: 1 },
              // { key: '1.25', text: '1.25x', value: 1.25 },
              { key: "1.5", text: "1.5x", value: 1.5 },
              // { key: '1.75', text: '1.75x', value: 1.75 },
              { key: "2", text: "2x", value: 2 },
              { key: "3", text: "3x", value: 3 },
            ].map((item) => (
              <Menu.Item
                key={item.key}
                onClick={() => roomSetPlaybackRate(item.value)}
                rightSection={
                  roomPlaybackRate === item.value ? <IconCheck /> : null
                }
              >
                {item.text}
              </Menu.Item>
            ))}
          </Menu.Dropdown>
        </Menu>
      }
      <IconRepeat
        onClick={() => {
          if (!disabled) {
            props.roomSetLoop(Boolean(!props.loop));
          }
        }}
        className={` ${styles.action}`}
        title="Loop"
        color={props.loop ? "green" : softWhite}
      />
      {props.isYouTube ? (
        <Menu>
          <Menu.Target>
            <IconBadgeCc className={styles.action} />
          </Menu.Target>
          <Menu.Dropdown>
            {[
              { key: "hidden", text: "Off", value: "hidden" },
              { key: "en", text: "English", value: "showing" },
              { key: "es", text: "Spanish", value: "showing" },
            ].map((item) => (
              <Menu.Item
                key={item.key}
                onClick={() =>
                  props.localSetSubtitleMode(
                    item.value as TextTrackMode,
                    item.key,
                  )
                }
              >
                {item.text}
              </Menu.Item>
            ))}
          </Menu.Dropdown>
        </Menu>
      ) : (
        <IconBadgeCc
          onClick={() => {
            localSubtitleModal();
          }}
          className={` ${styles.action}`}
          title="Captions"
          color={subtitled ? "green" : softWhite}
        />
      )}
      {props.audioTracks && props.audioTracks.length > 1 && (
        // Local to this device, so unlike the room controls it isn't affected by the lock
        <Menu>
          <Menu.Target>
            <IconHeadphones
              className={styles.action}
              title="Audio track"
              color={softWhite}
            />
          </Menu.Target>
          <Menu.Dropdown>
            <Menu.Label>Audio track</Menu.Label>
            {props.audioTracks.map((track) => (
              <Menu.Item
                key={track.id}
                onClick={() => props.localSetAudioTrack?.(track.id)}
                rightSection={
                  props.audioTrackId === track.id ? <IconCheck /> : null
                }
              >
                {track.label}
              </Menu.Item>
            ))}
          </Menu.Dropdown>
        </Menu>
      )}
      <IconTheater
        onClick={() => localFullScreen(false)}
        className={` ${styles.action}`}
        title="Theater Mode"
      />
      <IconMaximize
        onClick={() => localFullScreen(true)}
        className={` ${styles.action}`}
        title="Fullscreen"
      />
      {muted ? (
        <IconVolumeOff
          onClick={() => {
            localToggleMute();
          }}
          className={` ${styles.action}`}
        />
      ) : (
        <IconVolume
          onClick={() => {
            localToggleMute();
          }}
          className={` ${styles.action}`}
        />
      )}
      <div
        style={{
          // self-host patch: on mobile the wrapped controls bar puts the volume
          // controls on their own line — let the slider stretch to fill it so it
          // looks intentional and is easier to grab (desktop keeps the fixed 100px)
          flex: isMobile() ? "1 1 auto" : undefined,
          width: isMobile() ? undefined : "100px",
        }}
        ref={volumeSliderRef}
      >
        <Slider
          value={props.volumePos}
          disabled={muted}
          min={0}
          max={1}
          step={0.01}
          onChange={(value: number) => {
            props.localSetVolume(value);
          }}
        />
      </div>
    </div>
  );
};
