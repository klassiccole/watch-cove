import React, { useCallback, useContext, useEffect, useRef, useState } from "react";
import { serverPath, getUserImage, softWhite, isMobile } from "../../utils/utils";
import { WP_THEMES, useWpTheme } from "../../utils/themes"; // self-host patch: theme-aware wordmark
import { ActionIcon, Avatar, Button, Menu, Text } from "@mantine/core";
import firebase from "firebase/compat/app";
import "firebase/compat/auth";
import { SubscribeButton } from "../SubscribeButton/SubscribeButton";
import { ProfileModal } from "../Modal/ProfileModal";
import Announce from "../Announce/Announce";
import { InviteButton } from "../InviteButton/InviteButton";
import appStyles from "../App/App.module.css";
import { MetadataContext } from "../../MetadataContext";
import config from "../../config";
import {
  IconBrandDiscord,
  IconBrandFacebookFilled,
  IconBrandGithub,
  IconBrandGoogleFilled,
  IconCirclePlusFilled,
  IconDatabase,
  IconLogin,
  IconMailFilled,
  IconTrash,
} from "@tabler/icons-react";
import styles from "./TopBar.module.css";

export async function createRoom(
  user: firebase.User | undefined,
  openNewTab: boolean | undefined,
  video: string = "",
) {
  // self-host patch: numbered rooms room1-room6 (cap 6), no server round-trip,
  // no persistence — joining a room name recreates it if it died.
  if (!video) {
    // self-host patch: server picks the next number (room1-room6) so all devices stay in sync
    let name = "";
    try {
      const resp = await fetch(serverPath + "/createNumberedRoom", { method: "POST" });
      if (resp.ok) {
        const data = await resp.json();
        name = data.name;
      }
    } catch (e) {
      // fall through to the local fallback below
    }
    if (!name) {
      // offline fallback: just go to room1
      name = "/room1";
    }
    if (openNewTab) {
      window.open("/watch" + name);
    } else {
      window.location.assign("/watch" + name);
    }
    return;
  }
  const uid = user?.uid;
  const token = await user?.getIdToken();
  const response = await fetch(serverPath + "/createRoom", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      uid,
      token,
      video,
    }),
  });
  const data = await response.json();
  const { name } = data;
  if (openNewTab) {
    window.open("/watch" + name);
  } else {
    window.location.assign("/watch" + name);
  }
}

export const NewRoomButton = (props: {
  size?: string;
  openNewTab?: boolean;
}) => {
  const context = useContext(MetadataContext);
  // self-host patch: wordmark follows the selected palette
  const { themeName } = useWpTheme();
  const palette = WP_THEMES[themeName] ?? WP_THEMES.emerald;
  const onClick = useCallback(async () => {
    await createRoom(context.user, props.openNewTab);
  }, [context.user, props.openNewTab]);
  return (
    <Button
      size={props.size}
      onClick={onClick}
      leftSection={isMobile() ? undefined : <IconCirclePlusFilled />}
    >
      {isMobile() ? <IconCirclePlusFilled /> : "New Room"}
    </Button>
  );
};


export class ListRoomsButton extends React.Component<{}> {
  static contextType = MetadataContext;
  declare context: React.ContextType<typeof MetadataContext>;
  public state = { rooms: [] as PersistentRoom[] };

  componentDidMount() {
    this.refreshRooms();
  }

  refreshRooms = async () => {
    if (this.context.user) {
      const token = await this.context.user.getIdToken();
      const response = await fetch(
        serverPath + `/listRooms?uid=${this.context.user?.uid}&token=${token}`,
      );
      this.setState({ rooms: await response.json() });
    }
  };

  deleteRoom = async (roomId: string) => {
    if (this.context.user) {
      const token = await this.context.user.getIdToken();
      await fetch(
        serverPath +
          `/deleteRoom?uid=${this.context.user?.uid}&token=${token}&roomId=${roomId}`,
        { method: "DELETE" },
      );
      this.setState({
        rooms: this.state.rooms.filter((room) => room.roomId !== roomId),
      });
      this.refreshRooms();
    }
  };

  render() {
    return (
      <Menu>
        <Menu.Target>
          <Button
            color="grey"
            onClick={this.refreshRooms}
            leftSection={<IconDatabase />}
          >
            My rooms
          </Button>
        </Menu.Target>
        <Menu.Dropdown>
          {this.state.rooms.length === 0 && (
            <Menu.Item disabled>You have no permanent rooms.</Menu.Item>
          )}
          {this.state.rooms.map((room: any) => {
            return (
              <Menu.Item
                key={room.roomId}
                component="a"
                href={
                  room.vanity ? "/r/" + room.vanity : "/watch" + room.roomId
                }
              >
                <div style={{ display: "flex", alignItems: "center" }}>
                  <div>
                    <Text>
                      {room.vanity
                        ? `/r/${room.vanity}`
                        : `/watch${room.roomId}`}
                    </Text>
                    <Text size="xs" c="grey">
                      {room.roomId}
                    </Text>
                  </div>
                  <div style={{ marginLeft: "auto", paddingLeft: "20px" }}>
                    <ActionIcon
                      onClick={(e: React.MouseEvent) => {
                        e.stopPropagation();
                        e.nativeEvent.stopImmediatePropagation();
                        e.preventDefault();
                        this.deleteRoom(room.roomId);
                      }}
                      color="red"
                    >
                      <IconTrash size={16} />
                    </ActionIcon>
                  </div>
                </div>
              </Menu.Item>
            );
          })}
        </Menu.Dropdown>
      </Menu>
    );
  }
}

export const TopBar = (props: {
  hideNewRoom?: boolean;
  hideSignin?: boolean;
  hideMyRooms?: boolean;
  roomTitle?: string;
  roomDescription?: string;
  roomTitleColor?: string;
  mediaTitle?: string; // self-host patch: title of the currently playing video
}) => {
  const context = useContext(MetadataContext);
  // self-host patch: wordmark follows the selected palette
  const { themeName } = useWpTheme();
  const palette = WP_THEMES[themeName] ?? WP_THEMES.emerald;
  const subscribeButton = <SubscribeButton />;
  // ─── WP: now-playing title (center, marquee when overlong; desktop only) ───
  const titleWrapRef = useRef<HTMLDivElement>(null);
  const titleTextRef = useRef<HTMLDivElement>(null);
  const [marquee, setMarquee] = useState({ distance: 0, duration: 12 });
  useEffect(() => {
    const measure = () => {
      const wrap = titleWrapRef.current;
      const text = titleTextRef.current;
      if (!wrap || !text) {
        setMarquee({ distance: 0, duration: 12 });
        return;
      }
      const distance = text.scrollWidth - wrap.clientWidth;
      if (distance > 8) {
        setMarquee({ distance, duration: Math.max(8, distance / 25) });
      } else {
        setMarquee({ distance: 0, duration: 12 });
      }
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [props.mediaTitle]);
  return (
    <React.Fragment>
      <div
        className={appStyles.topBarRoot}
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          padding: "8px 14px",
          paddingBottom: "8px",
          marginBottom: 0,
          rowGap: "8px",
        }}
      >
        <a href="/" style={{ display: "flex", marginRight: "14px" }}>
          <img
            style={{ width: "48px", height: "48px", borderRadius: "50%" }}
            src="/logo192.png"
          />
          {/* <div
              style={{
                height: '48px',
                width: '48px',
                marginRight: '10px',
                borderRadius: '50%',
                position: 'relative',
                backgroundColor: '#' + colorMappings.blue,
              }}
            >
              <Icon
                inverted
                name="film"
                size="large"
                style={{
                  position: 'absolute',
                  top: 8,
                  width: '100%',
                  margin: '0 auto',
                }}
              />
              <Icon
                inverted
                name="group"
                size="large"
                color="green"
                style={{
                  position: 'absolute',
                  bottom: 8,
                  width: '100%',
                  margin: '0 auto',
                }}
              />
            </div> */}
        </a>
        {props.roomTitle || props.roomDescription ? (
          <div
            style={{
              display: "flex",
              flexDirection: "column",
              justifyContent: "center",
              marginRight: 10,
              marginLeft: 10,
            }}
          >
            <div
              style={{
                fontSize: "30px",
                lineHeight: "30px",
                color: props.roomTitleColor || softWhite,
                fontWeight: 700,
                letterSpacing: 1,
              }}
            >
              {props.roomTitle?.toUpperCase()}
            </div>
            <Text size="sm" style={{}}>
              {props.roomDescription}
            </Text>
          </div>
        ) : (
          <React.Fragment>
            <a href="/" style={{ display: "flex", textDecoration: "none" }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                }}
              >
                {/* self-host patch: wordmark WATCH + COVE (two-tone, palette-aware) */}
                <div
                  style={{
                    display: "flex",
                    alignItems: "baseline",
                  }}
                >
                  <div
                    style={{
                      textTransform: "uppercase",
                      fontWeight: 700,
                      color: palette.primary, // follows the selected palette
                      fontSize: "30px",
                      lineHeight: "30px",
                    }}
                  >
                    Watch
                  </div>
                  <div
                    style={{
                      textTransform: "uppercase",
                      fontWeight: 700,
                      color: palette.secondary, // secondary tone from the same palette
                      fontSize: "30px",
                      lineHeight: "30px",
                    }}
                  >
                    Cove
                  </div>
                </div>
              </div>
            </a>
          </React.Fragment>
        )}
        <Announce />
        {/* self-host patch: centered now-playing title between logo and New Room button;
            horizontal padding is a hard boundary so the (marquee-clipped) title can
            never visually touch the logo or the buttons, no matter how long it is */}
        <div
          style={{
            flex: 1,
            minWidth: 0,
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            padding: "0 16px",
          }}
        >
          {!isMobile() && props.mediaTitle ? ( // self-host patch: now-playing title hidden on mobile
            <div
              ref={titleWrapRef}
              title={props.mediaTitle}
              style={{
                minWidth: 0,
                maxWidth: "100%",
                overflow: "hidden",
                whiteSpace: "nowrap",
                fontSize: "24px",
                fontWeight: 600,
                lineHeight: "36px",
                color: softWhite,
                opacity: 0.9,
              }}
            >
              <div
                ref={titleTextRef}
                style={
                  marquee.distance > 0
                    ? {
                        display: "inline-block",
                        whiteSpace: "nowrap",
                        // self-host patch: scroll long titles (marquee)
                        animation: `marquee ${marquee.duration.toFixed(1)}s linear infinite`,
                        "--marquee-distance": `${marquee.distance}px`,
                      } as React.CSSProperties
                    : { display: "inline-block", whiteSpace: "nowrap" }
                }
              >
                {props.mediaTitle}
              </div>
            </div>
          ) : null}
        </div>
        {!isMobile() && (
        <div
          className={appStyles.mobileStack}
          style={{
            display: "flex",
            marginLeft: "auto",
            alignItems: "center",
            gap: "4px",
          }}
        >
          {/* self-host patch: Discord/GitHub links removed */}
          {!props.hideNewRoom && <NewRoomButton openNewTab />}
          {!props.hideMyRooms && context.user && <ListRoomsButton />}
          {subscribeButton}
          {/* self-host patch: Sign in button removed (no Firebase auth on this build) */}
        </div>
        )}
      </div>
    </React.Fragment>
  );
};
