import React, { RefObject, useContext, useEffect, useState } from "react";
import {
  ActionIcon,
  Avatar,
  Button,
  HoverCard,
  Loader,
  Text,
  TextInput,
} from "@mantine/core";
import {
  IconGif, // self-host patch: GIF search button
  IconPlayerPlayFilled, // self-host patch (issue #24): play button on chat link cards
} from "@tabler/icons-react";
import data from "@emoji-mart/data"; // self-host patch: bundle the full emoji set locally (no CDN)
import Picker from "@emoji-mart/react";
import { init } from "emoji-mart";
// import onClickOutside from 'react-onclickoutside';
//@ts-expect-error
import Linkify from "react-linkify";
import { SecureLink } from "react-secure-link";
import styles from "./Chat.module.css";

import {
  debounce,
  formatTimestamp,
  getColorForStringHex,
  getDefaultPicture,
  getOrCreateClientId,
  isEmojiString,
  isMobile,
  serverPath,
} from "../../utils/utils";
import { UserMenu } from "../UserMenu/UserMenu";
import { Socket } from "socket.io-client";
import {
  CSSTransition,
  SwitchTransition,
  TransitionGroup,
} from "react-transition-group";
import { MetadataContext } from "../../MetadataContext";

const clientId = getOrCreateClientId();
const truncateReply = (input?: string, max = 30) =>
  input && input.length > max ? `${input.slice(0, max)}...` : input || "";

interface ChatProps {
  chat: ChatMessage[];
  nameMap: StringDict;
  pictureMap: StringDict;
  socket: Socket;
  scrollTimestamp: number;
  className?: string;
  getMediaDisplayName: (input?: string) => string;
  playMedia: (url: string) => void; // self-host patch (issue #24): play button on chat link cards
  hide?: boolean;
  isChatDisabled?: boolean;
  owner: string | undefined;
  ref: RefObject<Chat>;
}

export class Chat extends React.Component<ChatProps> {
  static contextType = MetadataContext;
  declare context: React.ContextType<typeof MetadataContext>;
  public state = {
    chatMsg: "",
    replyTo: undefined as
      | { id: string; timestamp: string; msg?: string }
      | undefined,
    isNearBottom: true,
    isPickerOpen: false,
    isGifOpen: false, // self-host patch: GIF search panel
    gifQuery: "",
    gifResults: [] as { url: string; preview: string; title: string }[],
    gifLoading: false,
    reactionMenu: {
      isOpen: false,
      selectedMsgId: "",
      selectedMsgTimestamp: "",
      yPosition: 0,
      xPosition: 0,
    },
  };
  messagesRef = React.createRef<HTMLDivElement>();
  chatInputRef = React.createRef<HTMLInputElement>();

  async componentDidMount() {
    this.scrollToBottom();
    this.messagesRef.current?.addEventListener("scroll", this.onScroll);
    init({ data }); // self-host patch: full emoji collection from local bundle
  }

  componentDidUpdate(prevProps: ChatProps) {
    if (this.props.scrollTimestamp !== prevProps.scrollTimestamp) {
      if (prevProps.scrollTimestamp === 0 || this.state.isNearBottom) {
        this.scrollToBottom();
      }
    }
    if (this.props.hide !== prevProps.hide) {
      this.scrollToBottom();
    }
  }

  setReactionMenu = (
    isOpen: boolean,
    selectedMsgId?: string,
    selectedMsgTimestamp?: string,
    yPosition?: number,
    xPosition?: number,
  ) => {
    this.setState({
      reactionMenu: {
        isOpen,
        selectedMsgId,
        selectedMsgTimestamp,
        yPosition,
        xPosition,
      },
    });
  };

  handleReactionClick = (value: string, id?: string, timestamp?: string) => {
    const msg = this.props.chat.find(
      (m) => m.id === id && m.timestamp === timestamp,
    );
    const data = {
      value,
      msgId: id || this.state.reactionMenu.selectedMsgId,
      msgTimestamp: timestamp || this.state.reactionMenu.selectedMsgTimestamp,
    };
    if (msg?.reactions?.[value].includes(clientId)) {
      this.props.socket.emit("CMD:removeReaction", data);
    } else {
      this.props.socket.emit("CMD:addReaction", data);
    }
  };

  updateChatMsg = (e: any) => {
    // console.log(e.target.selectionStart);
    this.setState({ chatMsg: e.target.value });
  };

  sendChatMsg = () => {
    if (!this.state.chatMsg) {
      return;
    }
    if (this.chatTooLong()) {
      return;
    }
    if (this.state.replyTo?.id && this.state.replyTo.timestamp) {
      const chatPayload: ChatPayload = {
        msg: this.state.chatMsg,
        replyToId: this.state.replyTo.id,
        replyToTimestamp: this.state.replyTo.timestamp,
      };
      this.props.socket.emit("CMD:chatV2", chatPayload);
      this.setState({ chatMsg: "", replyTo: undefined });
      return;
    }
    this.setState({ chatMsg: "", replyTo: undefined });
    this.props.socket.emit("CMD:chat", this.state.chatMsg);
  };

  setReplyTo = (id: string, timestamp: string, msg?: string) => {
    this.setState({ replyTo: { id, timestamp, msg } });
    this.chatInputRef.current?.focus();
  };

  clearReplyTo = () => {
    this.setState({ replyTo: undefined });
  };

  chatTooLong = () => {
    return Boolean(this.state.chatMsg?.length > 10000);
  };

  onScroll = () => {
    this.setState({ isNearBottom: this.isChatNearLatest() });
  };

  // self-host patch: on mobile the newest message is rendered first (top), so
  // "latest" is the top of the scroll area instead of the bottom
  isChatNearLatest = () => {
    if (!this.messagesRef.current) {
      return false;
    }
    if (isMobile()) {
      return this.messagesRef.current.scrollTop < 50;
    }
    return (
      this.messagesRef.current.scrollHeight -
        this.messagesRef.current.scrollTop -
        this.messagesRef.current.offsetHeight <
      50
    );
  };

  isChatNearBottom = () => {
    return this.isChatNearLatest();
  };

  scrollToLatest = () => {
    if (this.messagesRef.current) {
      if (isMobile()) {
        this.messagesRef.current.scrollTop = 0;
      } else {
        this.messagesRef.current.scrollTop =
          this.messagesRef.current.scrollHeight;
      }
    }
  };

  scrollToBottom = () => {
    this.scrollToLatest();
  };

  formatMessage = (cmd: string, msg?: string): React.ReactNode | string => {
    if (cmd === "host") {
      return (
        <React.Fragment>
          {`changed the video to `}
          <span style={{ textTransform: "initial" }}>
            {this.props.getMediaDisplayName(msg)}
          </span>
        </React.Fragment>
      );
    } else if (cmd === "playlistAdd") {
      return (
        <React.Fragment>
          {`added to the playlist: `}
          <span style={{ textTransform: "initial" }}>
            {this.props.getMediaDisplayName(msg)}
          </span>
        </React.Fragment>
      );
    } else if (cmd === "seek") {
      // self-host patch: live streams store the position as a negative offset
      // from the live edge — "jumped to -36:36" means nothing to a human
      return Number(msg) < 0
        ? `jumped around on the live stream`
        : `jumped to ${formatTimestamp(msg)}`;
    } else if (cmd === "play") {
      return Number(msg) < 0
        ? `started the video (live)`
        : `started the video at ${formatTimestamp(msg)}`;
    } else if (cmd === "pause") {
      return Number(msg) < 0
        ? `paused the video (live)`
        : `paused the video at ${formatTimestamp(msg)}`;
    } else if (cmd === "playbackRate") {
      return `set the playback rate to ${msg === "0" ? "auto" : `${msg}x`}`;
    } else if (cmd === "lock") {
      return `locked the room`;
    } else if (cmd === "unlock") {
      return "unlocked the room";
    }
    return cmd;
  };

  addEmoji = (emoji: any) => {
    this.setState({ chatMsg: this.state.chatMsg + emoji.native });
  };

  // ─── WP: GIF search + send (Tenor/Giphy via server proxy) ───
  fetchGifs = async (query: string) => {
    this.setState({ gifLoading: true });
    try {
      const resp = await fetch(
        serverPath + "/giphy/search?q=" + encodeURIComponent(query),
      );
      if (!resp.ok) {
        this.setState({ gifLoading: false, gifResults: [] });
        return;
      }
      const data = await resp.json();
      this.setState({ gifLoading: false, gifResults: data.results ?? [] });
    } catch (e) {
      this.setState({ gifLoading: false, gifResults: [] });
    }
  };

  debouncedFetchGifs = debounce((value: string) => {
    this.fetchGifs(value);
  }, 400);

  setGifQuery = (value: string) => {
    this.setState({ gifQuery: value });
    this.debouncedFetchGifs(value);
  };

  sendGif = (url: string) => {
    this.setState({ isGifOpen: false, gifQuery: "", gifResults: [] });
    if (this.state.replyTo?.id && this.state.replyTo.timestamp) {
      this.props.socket.emit("CMD:chatV2", {
        msg: url,
        replyToId: this.state.replyTo.id,
        replyToTimestamp: this.state.replyTo.timestamp,
      });
    } else {
      this.props.socket.emit("CMD:chat", url);
    }
  };

  render() {
    return (
      <div
        className={this.props.className + " " + styles.chatRoot} // self-host patch: chatRoot hook for mobile entry-on-top layout
        style={{
          display: this.props.hide ? "none" : "flex",
          flexDirection: "column",
          flexGrow: 1,
          minHeight: 0,
          marginTop: 0,
          marginBottom: 0,
          padding: "8px",
          backgroundColor: "rgba(30,30,30,1)",
        }}
      >
        <div
          className={styles.chatContainer}
          ref={this.messagesRef}
          style={{ position: "relative" }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {/* self-host patch: mobile renders newest-first (top) — reverse the array */}
            {(isMobile() ? [...this.props.chat].reverse() : this.props.chat).map(
              (msg) => (
              <ChatMessage
                key={msg.timestamp + msg.id}
                className={
                  msg.id === this.state.reactionMenu.selectedMsgId &&
                  msg.timestamp === this.state.reactionMenu.selectedMsgTimestamp
                    ? styles.selected
                    : ""
                }
                message={msg}
                pictureMap={this.props.pictureMap}
                nameMap={this.props.nameMap}
                formatMessage={this.formatMessage}
                getMediaDisplayName={this.props.getMediaDisplayName} // self-host patch (issue #16)
                playMedia={this.props.playMedia} // self-host patch (issue #24)
                owner={this.props.owner}
                socket={this.props.socket}
                isChatDisabled={this.props.isChatDisabled}
                setReactionMenu={this.setReactionMenu}
                handleReactionClick={this.handleReactionClick}
                onReply={this.setReplyTo}
              />
            ))}
            {/* <div ref={this.messagesEndRef} /> */}
          </div>
          {!this.state.isNearBottom && (
            <Button
              size="xs"
              onClick={this.scrollToLatest}
              style={{
                position: "sticky",
                // self-host patch: on mobile "latest" is the top of the list
                ...(isMobile() ? { top: 0 } : { bottom: 0 }),
                display: "block",
                margin: "0 auto",
              }}
            >
              {isMobile() ? "Jump to latest" : "Jump to bottom"}
            </Button>
          )}
        </div>
        {this.state.isPickerOpen && (
          <div
            className={styles.floatingPanel} // self-host patch: mobile anchors this under the top input
            // self-host patch: fluid width — fixed emoji-picker width bled past the
            // narrower (350px) chat column
            style={{ position: "absolute", bottom: "60px", width: "100%" }}
          >
            <Picker
              theme="dark"
              previewPosition="none"
              maxFrequentRows={1}
              style={{ width: "100%" }}
              onEmojiSelect={this.addEmoji}
              onClickOutside={() => this.setState({ isPickerOpen: false })}
            />
          </div>
        )}
        {/* self-host patch: GIF search panel */}
        {this.state.isGifOpen && (
          <div
            className={styles.floatingPanel} // self-host patch: mobile anchors this under the top input
            style={{
              position: "absolute",
              bottom: "60px",
              right: 0,
              // self-host patch: fluid width — 380px was wider than the 350px chat
              // column, so the panel bled past / got clipped by the column edge
              width: "100%",
              maxHeight: 360,
              background: "#1a1a1a",
              border: "1px solid #333",
              borderRadius: 8,
              padding: 8,
              zIndex: 100,
              display: "flex",
              flexDirection: "column",
              gap: 8,
            }}
          >
            <TextInput
              placeholder="Search GIFs..."
              value={this.state.gifQuery}
              onChange={(e: any) => this.setGifQuery(e.currentTarget.value)}
              data-autofocus
            />
            <div
              style={{
                overflowY: "auto",
                display: "flex",
                flexWrap: "wrap",
                gap: 4,
                alignContent: "flex-start",
              }}
            >
              {this.state.gifLoading && <Loader size="sm" />}
              {!this.state.gifLoading &&
                this.state.gifResults.length === 0 &&
                this.state.gifQuery && <Text size="sm" c="dimmed">No GIFs found</Text>}
              {!this.state.gifLoading &&
                this.state.gifResults.map((gif) => (
                  <img
                    key={gif.url}
                    src={gif.preview}
                    alt={gif.title}
                    title={gif.title}
                    onClick={() => this.sendGif(gif.url)}
                    style={{
                      width: "110px",
                      borderRadius: 4,
                      cursor: "pointer",
                    }}
                  />
                ))}
            </div>
          </div>
        )}
        <CSSTransition
          in={this.state.reactionMenu.isOpen}
          timeout={300}
          classNames={{
            enter: styles["reactionMenu-enter"],
            enterActive: styles["reactionMenu-enter-active"],
            exit: styles["reactionMenu-exit"],
            exitActive: styles["reactionMenu-exit-active"],
          }}
          unmountOnExit
        >
          <div
            style={{
              position: "fixed",
              top: Math.min(
                this.state.reactionMenu.yPosition - 150,
                window.innerHeight - 450,
              ),
              left: this.state.reactionMenu.xPosition - 240,
            }}
          >
            <Picker
              theme="dark"
              previewPosition="none"
              maxFrequentRows={1}
              perLine={6}
              onClickOutside={() => this.setReactionMenu(false)}
              onEmojiSelect={(emoji: any) => {
                this.handleReactionClick(emoji.native);
                this.setReactionMenu(false);
              }}
            />
          </div>
          {/* <ReactionMenu
            handleReactionClick={this.handleReactionClick}
            closeMenu={() => this.setReactionMenu(false)}
            yPosition={this.state.reactionMenu.yPosition}
            xPosition={this.state.reactionMenu.xPosition}
          /> */}
        </CSSTransition>
        {this.state.replyTo && (
          <div
            className={styles.replyComposer}
            style={{
              marginTop: 10,
              padding: "6px 8px",
              borderLeft: "2px solid rgb(46, 137, 212)",
              background: "rgba(255, 255, 255, 0.06)",
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              gap: 8,
            }}
          >
            <div className={styles.small + " " + styles.light}>
              Replying to {this.props.nameMap[this.state.replyTo.id] || "Unknown"}
              {this.state.replyTo.msg ? (
                <div
                  style={{
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    maxWidth: 260,
                  }}
                >
                  {this.state.replyTo.msg}
                </div>
              ) : null}
            </div>
            <Button size="xs" variant="subtle" onClick={this.clearReplyTo}>
              Cancel
            </Button>
          </div>
        )}
        <TextInput
          ref={this.chatInputRef}
          className={styles.chatInput} // self-host patch: moves to the top on mobile
          rightSectionWidth={76} // self-host patch: fit BOTH the GIF and emoji buttons
          style={{ marginTop: "10px" }}
          onKeyDown={(e: any) => e.key === "Enter" && this.sendChatMsg()}
          onChange={this.updateChatMsg}
          value={this.state.chatMsg}
          error={this.chatTooLong()}
          disabled={this.props.isChatDisabled}
          placeholder={
            this.props.isChatDisabled
              ? "The chat was disabled by the room owner."
              : "Enter a message..."
          }
          rightSection={
            <div style={{ display: "flex", gap: "4px" }}>
              {/* self-host patch: GIF search button (left of emoji so it doesn't bleed off the edge) */}
              <ActionIcon
                color="red"
                title="Search GIFs"
                onClick={() => {
                  const curr = this.state.isGifOpen;
                  this.setState({ isGifOpen: !curr, isPickerOpen: false });
                  if (!curr && this.state.gifResults.length === 0 && !this.state.gifLoading) {
                    this.fetchGifs(this.state.gifQuery || "");
                  }
                }}
                disabled={this.props.isChatDisabled}
              >
                <IconGif />
              </ActionIcon>
              <ActionIcon
                onClick={() => {
                  // Add a delay to prevent the click from triggering onClickOutside
                  const curr = this.state.isPickerOpen;
                  setTimeout(() => this.setState({ isPickerOpen: !curr }), 100);
                }}
                disabled={this.props.isChatDisabled}
              >
                <span role="img" aria-label="Emoji">
                  😀
                </span>
              </ActionIcon>
            </div>
          }
        >
          {/* <Icon onClick={this.sendChatMsg} name="send" inverted circular link /> */}
        </TextInput>
      </div>
    );
  }
}

// ─── self-host patch (issue #16): link preview cards ───
// Chat links render as compact cards (YouTube: thumbnail + resolved title via
// the server's /resolveTitle route, cached; anything else: a hostname chip)
// instead of raw clickable strings.
const ytIdFromUrl = (url: string) => {
  const m =
    /(?:youtube\.com\/(?:.*[?&]v=|(?:v|e(?:mbed)?)\/|shorts\/)|youtu\.be\/)([^"&?/\s]{11})/.exec(
      url,
    );
  return m?.[1];
};

const firstUrlIn = (text: string) => {
  const m = /https?:\/\/[^\s]+/.exec(text ?? "");
  return m?.[0];
};

const linkTitleCache = new Map<string, string>();

// self-host patch (issue #16): Kick channel cards — kick.com/{slug} links render
// with the channel banner/name (server route, cached)
interface KickPreviewData {
  name: string;
  banner?: string;
  avatar?: string;
  isLive: boolean;
  viewers?: number;
}
const kickPreviewCache = new Map<string, KickPreviewData>();

// self-host patch (issue #16): Twitch channel cards — twitch.tv/{channel} links
// render with avatar/name (server GQL route, cached)
interface TwitchPreviewData {
  name: string;
  banner?: string;
  avatar?: string;
  isLive: boolean;
  viewers?: number;
}
const twitchPreviewCache = new Map<string, TwitchPreviewData>();
const TWITCH_RESERVED_PATHS = new Set([
  "videos", "directory", "settings", "downloads", "store", "p", "search",
  "privacy", "terms", "jobs", "team", "teams", "turbo", "friends",
  "moderator", "crowd", "inventory", "wallet", "drops", "u",
]);
const twitchLoginFromUrl = (url: string) => {
  const m = /^https?:\/\/(www\.)?twitch\.tv\/([A-Za-z0-9_]{2,25})/.exec(url);
  if (!m) {
    return undefined;
  }
  const login = m[2].toLowerCase();
  return TWITCH_RESERVED_PATHS.has(login) ? undefined : login;
};

const useTwitchPreview = (login: string | undefined) => {
  const [data, setData] = useState<TwitchPreviewData | undefined>(
    login ? twitchPreviewCache.get(login) : undefined,
  );
  useEffect(() => {
    if (!login || twitchPreviewCache.has(login)) {
      return;
    }
    let cancelled = false;
    fetch(serverPath + "/api/twitch/channel/" + encodeURIComponent(login))
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled && d && !d.error) {
          const preview: TwitchPreviewData = {
            name: d.name,
            banner: d.banner,
            avatar: d.avatar,
            isLive: Boolean(d.isLive),
            viewers: d.viewers,
          };
          twitchPreviewCache.set(login, preview);
          setData(preview);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [login]);
  return data;
};
const kickSlugFromUrl = (url: string) => {
  const m = /^https?:\/\/(www\.)?kick\.com\/([A-Za-z0-9_-]+)/.exec(url);
  return m?.[2];
};

const useKickPreview = (slug: string | undefined) => {
  const [data, setData] = useState<KickPreviewData | undefined>(
    slug ? kickPreviewCache.get(slug) : undefined,
  );
  useEffect(() => {
    if (!slug || kickPreviewCache.has(slug)) {
      return;
    }
    let cancelled = false;
    fetch(serverPath + "/api/kick/channel/" + encodeURIComponent(slug))
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled && d && !d.error) {
          const preview: KickPreviewData = {
            name: d.name,
            banner: d.banner,
            avatar: d.avatar,
            isLive: Boolean(d.isLive),
            viewers: d.viewers,
          };
          kickPreviewCache.set(slug, preview);
          setData(preview);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [slug]);
  return data;
};

// self-host patch (issue #24): URLs the room can play get a play button on
// their chat card
const playableChatLink = (url: string) => {
  return Boolean(
    ytIdFromUrl(url) ||
      kickSlugFromUrl(url) ||
      twitchLoginFromUrl(url) ||
      url.includes("/archive/file") ||
      url.includes("/proxy") ||
      /\.(mp4|webm|m3u8|mkv|mov)([?#]|$)/.test(url),
  );
};

const LinkPreview = ({
  url: rawUrl,
  label,
  onPlay,
}: {
  url: string;
  label?: string;
  onPlay?: () => void;
}) => {
  // self-host patch (issue #16): proxied "changed the video to" URLs carry the
  // real media URL in their displayName param — preview that instead
  let url = rawUrl;
  try {
    const displayName = new URL(rawUrl).searchParams.get("displayName");
    if (displayName && /^https?:\/\//.test(displayName)) {
      url = displayName;
    }
  } catch {
    // not a URL with params — keep as-is
  }
  const twitchLogin = twitchLoginFromUrl(url);
  const twitchData = useTwitchPreview(twitchLogin);
  const kickSlug = kickSlugFromUrl(url);
  const kickData = useKickPreview(kickSlug);
  const ytId = ytIdFromUrl(url);
  const [title, setTitle] = useState<string | undefined>(
    ytId ? linkTitleCache.get(url) : undefined,
  );
  useEffect(() => {
    if (!ytId || linkTitleCache.has(url)) {
      return;
    }
    let cancelled = false;
    fetch(serverPath + "/resolveTitle?url=" + encodeURIComponent(url))
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        const name = d?.name ?? "";
        if (!cancelled && name) {
          linkTitleCache.set(url, name);
          setTitle(name);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [url, ytId]);
  let hostname = url;
  try {
    hostname = new URL(url).hostname;
  } catch {
    // keep raw url
  }
  const playButton =
    onPlay && playableChatLink(url) ? (
      <ActionIcon
        className={styles.linkPreviewPlay}
        color="green"
        variant="filled"
        title="Play this in the room"
        onClick={(e: any) => {
          e.preventDefault();
          e.stopPropagation();
          onPlay();
        }}
      >
        <IconPlayerPlayFilled size={14} />
      </ActionIcon>
    ) : null;
  const card = (() => {
    if (twitchLogin) {
      const img = twitchData?.banner || twitchData?.avatar;
    return (
      <a
        className={styles.linkPreview}
        href={url}
        target="_blank"
        rel="noreferrer"
      >
        {img && (
          <img
            className={styles.linkPreviewThumb}
            src={img}
            alt=""
            onError={(e) => {
              e.currentTarget.style.display = "none";
            }}
          />
        )}
        <span className={styles.linkPreviewText}>
          <span className={styles.linkPreviewTitle}>
            {twitchData?.isLive ? "🔴 " : ""}
            {twitchData?.name || twitchLogin}
          </span>
          <span className={styles.linkPreviewHost}>
            {twitchData?.isLive && twitchData.viewers
              ? `LIVE · ${twitchData.viewers.toLocaleString()} viewers`
              : "twitch.tv"}
          </span>
        </span>
      </a>
    );
  }
  if (kickSlug) {
    const img = kickData?.banner || kickData?.avatar;
    return (
      <a
        className={styles.linkPreview}
        href={url}
        target="_blank"
        rel="noreferrer"
      >
        {img && (
          <img
            className={styles.linkPreviewThumb}
            src={img}
            alt=""
            onError={(e) => {
              e.currentTarget.style.display = "none";
            }}
          />
        )}
        <span className={styles.linkPreviewText}>
          <span className={styles.linkPreviewTitle}>
            {kickData?.isLive ? "🔴 " : ""}
            {kickData?.name || kickSlug}
          </span>
          <span className={styles.linkPreviewHost}>
            {kickData?.isLive && kickData.viewers
              ? `LIVE · ${kickData.viewers.toLocaleString()} viewers`
              : "kick.com"}
          </span>
        </span>
      </a>
    );
  }
  if (ytId) {
    return (
      <a
        className={styles.linkPreview}
        href={url}
        target="_blank"
        rel="noreferrer"
      >
        <img
          className={styles.linkPreviewThumb}
          src={`https://i.ytimg.com/vi/${ytId}/mqdefault.jpg`}
          alt=""
          onError={(e) => {
            e.currentTarget.style.display = "none";
          }}
        />
        <span className={styles.linkPreviewText}>
          <span className={styles.linkPreviewTitle}>
            {title || label || "YouTube video"}
          </span>
          <span className={styles.linkPreviewHost}>youtube.com</span>
        </span>
      </a>
    );
  }
    return (
      <a className={styles.linkPreview} href={url} target="_blank" rel="noreferrer">
        <span className={styles.linkPreviewText}>
          <span className={styles.linkPreviewTitle}>
            {label || hostname}
          </span>
          <span className={styles.linkPreviewHost}>{hostname}</span>
        </span>
      </a>
    );
  })();
  return (
    <div className={styles.linkPreviewWrap}>
      {card}
      {playButton}
    </div>
  );
};

const ChatMessage = ({
  message,
  nameMap,
  pictureMap,
  formatMessage,
  getMediaDisplayName, // self-host patch (issue #16): labels for link cards
  playMedia, // self-host patch (issue #24): play button on link cards
  socket,
  owner,
  isChatDisabled,
  setReactionMenu,
  handleReactionClick,
  onReply,
  className,
}: {
  message: ChatMessage;
  nameMap: StringDict;
  pictureMap: StringDict;
  formatMessage: (cmd: string, msg?: string) => React.ReactNode;
  getMediaDisplayName: (input?: string) => string; // self-host patch (issue #16)
  playMedia: (url: string) => void; // self-host patch (issue #24): play button on link cards
  socket: Socket;
  owner: string | undefined;
  isChatDisabled: boolean | undefined;
  setReactionMenu: (
    isOpen: boolean,
    selectedMsgId?: string,
    selectedMsgTimestamp?: string,
    yPosition?: number,
    xPosition?: number,
  ) => void;
  handleReactionClick: (value: string, id?: string, timestamp?: string) => void;
  onReply: (id: string, timestamp: string, msg?: string) => void;
  className: string;
}) => {
  const { user } = useContext(MetadataContext);
  const { id, timestamp, cmd, msg, system, reactions, videoTS } =
    message;
  const spellFull = 5; // the number of people whose names should be written out in full in the reaction popup
  const imageMsg = renderImageString(msg);
  // self-host patch (issue #16): first http(s) link in a typed message, for the preview card
  const typedUrl = !cmd && msg ? firstUrlIn(msg) : undefined;
  const isOnlyUrl = Boolean(typedUrl && msg?.trim() === typedUrl);
  return (
    <div
      style={{
        display: "flex",
        gap: "8px",
        alignItems: "center",
        position: "relative",
        overflowWrap: "anywhere",
      }}
      className={`${styles.comment} ${className} ${
        message.replyToUserId === clientId ? styles.replyMessage : ""
      }`}
    >
      {id ? (
        <Avatar
          src={
            pictureMap[id] ||
            getDefaultPicture(nameMap[id], getColorForStringHex(id))
          }
        />
      ) : null}
      <div>
        <div
          style={{
            display: "flex",
            gap: "8px",
            alignItems: "flex-end",
            fontSize: 14,
          }}
        >
          <UserMenu
            displayName={nameMap[id] || id}
            timestamp={timestamp}
            socket={socket}
            userToManage={id}
            isChatMessage
            disabled={!Boolean(owner && owner === user?.uid)}
            trigger={
              <div
                style={{ cursor: "pointer", fontWeight: 700 }}
                className={`${styles.light} ${styles.hoverEffect}`}
              >
                {Boolean(system) && "System"}
                {nameMap[id] || id}
              </div>
            }
          />
          <div className={styles.small + " " + styles.dark}>
            <div title={new Date(timestamp).toLocaleDateString()}>
              {new Date(timestamp).toLocaleTimeString()}
              {/* self-host patch: live streams store the position as a negative
                  offset from the live edge — showing that raw read as "-36:37"
                  which means nothing to a human. Only show the position for VODs */}
              {Boolean(videoTS && videoTS > 0) && " @ "}
              {Boolean(videoTS && videoTS > 0) && formatTimestamp(videoTS)}
            </div>
          </div>
        </div>
        {/* self-host patch (issue #25): for media notices the raw URL text is
            dropped — the card carries the info; a tiny caption keeps context */}
        <div className={styles.light + " " + styles.system}>
          {cmd &&
            !(
              (cmd === "host" || cmd === "playlistAdd") &&
              msg &&
              /^https?:\/\//.test(msg)
            ) &&
            formatMessage(cmd, msg)}
        </div>
        {/* self-host patch (issue #16): link preview cards */}
        {(() => {
          if (imageMsg) {
            return null; // image messages already render themselves
          }
          if (
            (cmd === "host" || cmd === "playlistAdd") &&
            msg &&
            /^https?:\/\//.test(msg)
          ) {
            return (
              <React.Fragment>
                {/* self-host patch (issue #25): caption without the raw URL */}
                <div className={styles.linkPreviewCaption}>
                  {cmd === "host" ? "Changed the video to" : "Added to the playlist"}
                </div>
                <LinkPreview
                  url={msg}
                  label={getMediaDisplayName(msg)}
                  onPlay={() => playMedia(msg)}
                />
              </React.Fragment>
            );
          }
          if (!cmd && msg && typedUrl) {
            return <LinkPreview url={typedUrl} onPlay={() => playMedia(typedUrl)} />;
          }
          return null;
        })()}
        {message.replyToUserId && (
          <HoverCard withinPortal={false} openDelay={120}>
            <HoverCard.Target>
              <div className={styles.replyInfo}>
                {`Replying to @${nameMap[message.replyToUserId] || "user"}: `}
                {truncateReply(message.replyToMsg, 30)}
              </div>
            </HoverCard.Target>
            <HoverCard.Dropdown className={styles.replyTooltip}>
              {message.replyToMsg || ""}
            </HoverCard.Dropdown>
          </HoverCard>
        )}
        <Linkify
          componentDecorator={(
            decoratedHref: string,
            decoratedText: string,
            key: string,
          ) => (
            <SecureLink href={decoratedHref} key={key}>
              {decoratedText}
            </SecureLink>
          )}
        >
          <div
            className={`${styles.light} ${
              isEmojiString(msg) ? styles.emoji : ""
            }`}
          >
            {/* self-host patch (issue #16): a message that is only a link renders
                as the preview card instead of the raw string */}
            {!cmd && !imageMsg && !isOnlyUrl && msg}
          </div>
        </Linkify>
        {imageMsg}
        <div className={styles.commentMenu}>
          {id && id !== clientId && (
            <ActionIcon
              onClick={() => onReply(id, timestamp, msg)}
              disabled={isChatDisabled}
              style={{
                opacity: 1,
                display: "flex",
                justifyContent: "center",
                alignItems: "center",
                padding: 0,
                margin: 0,
                marginRight: 4,
              }}
            >
              <span role="img" aria-label="Reply" style={{ margin: 0, fontSize: 16 }}>
                ↩
              </span>
            </ActionIcon>
          )}
          <ActionIcon
            onClick={(e) => {
              //@ts-expect-error
              const viewportOffset = e.target.getBoundingClientRect();
              setTimeout(() => {
                setReactionMenu(
                  true,
                  id,
                  timestamp,
                  viewportOffset.top,
                  viewportOffset.right,
                );
              }, 100);
            }}
            disabled={isChatDisabled}
            style={{
              opacity: 1,
              display: "flex",
              justifyContent: "center",
              alignItems: "center",
              padding: 0,
              margin: 0,
            }}
          >
            <span
              role="img"
              aria-label="React"
              style={{ margin: 0, fontSize: 18 }}
            >
              😀
            </span>
          </ActionIcon>
        </div>
        <TransitionGroup>
          {Object.keys(reactions ?? []).map((key) =>
            reactions?.[key].length ? (
              <CSSTransition
                key={key}
                timeout={200}
                classNames={{
                  enter: styles["reaction-enter"],
                  enterActive: styles["reaction-enter-active"],
                  exit: styles["reaction-exit"],
                  exitActive: styles["reaction-exit-active"],
                }}
                unmountOnExit
              >
                <HoverCard>
                  <HoverCard.Target>
                    <div
                      className={`${styles.reactionContainer} ${
                        reactions[key].includes(clientId)
                          ? styles.highlighted
                          : ""
                      }`}
                      onClick={() =>
                        handleReactionClick(key, message.id, message.timestamp)
                      }
                    >
                      <span
                        style={{
                          fontSize: 17,
                          position: "relative",
                          bottom: 1,
                        }}
                      >
                        {key}
                      </span>
                      <SwitchTransition>
                        <CSSTransition
                          key={key + "-" + reactions[key].length}
                          classNames={{
                            enter: styles["reactionCounter-enter"],
                            enterActive: styles["reactionCounter-enter-active"],
                            exit: styles["reactionCounter-exit"],
                            exitActive: styles["reactionCounter-exit-active"],
                          }}
                          addEndListener={(node, done) =>
                            node.addEventListener("transitionend", done, false)
                          }
                          unmountOnExit
                        >
                          <span
                            className={styles.reactionCounter}
                            style={{
                              color: "rgba(255, 255, 255, 0.85)",
                              marginLeft: 3,
                            }}
                          >
                            {reactions[key].length}
                          </span>
                        </CSSTransition>
                      </SwitchTransition>
                    </div>
                  </HoverCard.Target>
                  <HoverCard.Dropdown>
                    {`${reactions[key]
                      .slice(0, spellFull)
                      .map((id) => nameMap[id] || "Unknown")
                      .concat(
                        reactions[key].length > spellFull
                          ? [`${reactions[key].length - spellFull} more`]
                          : [],
                      )
                      .reduce(
                        (text, value, i, array) =>
                          text +
                          (i < array.length - 1 ? ", " : " and ") +
                          value,
                      )} reacted.`}
                  </HoverCard.Dropdown>
                </HoverCard>
              </CSSTransition>
            ) : null,
          )}
        </TransitionGroup>
      </div>
    </div>
  );
};

export const renderImageString = (
  input: string | undefined,
): React.ReactNode | null => {
  // If a valid image string, return an image
  let regex =
    /^https?:\/\/.*\/.*\.(png|gif|webp|jpeg|jpg|heic|heif|jfif)\??.*$/gim;
  if (String(input)?.match(regex)) {
    return <img style={{ maxWidth: "100%" }} src={input} />;
  }
  return null;
};

// class ReactionMenuInner extends React.Component<{
//   handleReactionClick: (value: string, id?: string, timestamp?: string) => void;
//   closeMenu: () => void;
//   yPosition: number;
//   xPosition: number;
// }> {
//   state = {
//     containerWidth: 0,
//   };
//   handleClickOutside = () => {
//     this.props.closeMenu();
//   };
//   containerRef = React.createRef<HTMLDivElement>();
//   componentDidMount() {
//     this.setState({ containerWidth: this.containerRef.current?.offsetWidth });
//   }
//   render() {
//     return (
//       <div
//         ref={this.containerRef}
//         className={styles.reactionMenuContainer}
//         style={{
//           top: this.props.yPosition - 9,
//           left: this.props.xPosition - this.state.containerWidth - 35,
//         }}
//       >
//         {reactionEmojis.map((reaction) => (
//           <div
//             onClick={() => {
//               this.props.handleReactionClick(reaction);
//               this.props.closeMenu();
//             }}
//             style={{ cursor: 'pointer' }}
//           >
//             {reaction}
//           </div>
//         ))}
//       </div>
//     );
//   }
// }
// const ReactionMenu = onClickOutside(ReactionMenuInner);
