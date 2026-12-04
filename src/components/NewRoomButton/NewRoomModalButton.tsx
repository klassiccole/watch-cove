// ─── WP: room picker (New Room) ──────────────────────────────────────────
// self-host patch: the big top-bar "New Room" button became a 36px square
// icon in the username row (between Invite and Theme). Clicking opens a
// dialog listing the six numbered rooms (room1-room6); each row navigates
// there in this tab or opens it in a new tab.
import React, { useState } from "react";
import { ActionIcon, Modal, Text } from "@mantine/core";
import {
  IconArrowRight,
  IconDeviceDesktopPlus, // self-host patch: was IconCirclePlusFilled — screen icon with a plus at its edge (issue #14)
  IconExternalLink,
} from "@tabler/icons-react";

// Keep in sync with MAX_NUMBERED_ROOMS in server/server.ts
const MAX_NUMBERED_ROOMS = 6;

export const NewRoomModalButton = (props: { currentRoom?: string }) => {
  const [open, setOpen] = useState(false);
  const close = () => setOpen(false);

  const goToRoom = (room: string, newTab: boolean) => {
    const url = "/watch/" + room;
    if (newTab) {
      window.open(url);
    } else {
      window.location.assign(url);
    }
  };

  return (
    <>
      {open && (
        <Modal opened centered onClose={close} title="Rooms" size="auto">
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {Array.from({ length: MAX_NUMBERED_ROOMS }, (_, i) => {
              const room = "room" + (i + 1);
              const isCurrent = props.currentRoom === room;
              return (
                <div
                  key={room}
                  style={{
                    display: "flex",
                    gap: "8px",
                    alignItems: "center",
                    opacity: isCurrent ? 0.6 : 1,
                  }}
                >
                  <Text style={{ width: "72px" }}>Room {i + 1}</Text>
                  {isCurrent ? (
                    <Text size="sm" c="dimmed">
                      You're here
                    </Text>
                  ) : (
                    <>
                      <ActionIcon
                        variant="default"
                        size="36px"
                        title={"Go to " + room}
                        onClick={() => goToRoom(room, false)}
                      >
                        <IconArrowRight size={18} />
                      </ActionIcon>
                      <ActionIcon
                        variant="default"
                        size="36px"
                        title={"Open " + room + " in a new tab"}
                        onClick={() => goToRoom(room, true)}
                      >
                        <IconExternalLink size={18} />
                      </ActionIcon>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </Modal>
      )}
      <ActionIcon
        size="36px"
        color="red" // self-host patch: crimson, matches the invite/theme icons
        title="New room"
        onClick={() => setOpen(true)}
      >
        <IconDeviceDesktopPlus />
      </ActionIcon>
    </>
  );
};
