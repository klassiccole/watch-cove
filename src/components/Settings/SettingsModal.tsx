import React, { useState, useCallback } from "react";
import { Badge, Modal, Switch } from "@mantine/core";
import { getCurrentSettings, updateSettings } from "./LocalSettings";
import styles from "./Settings.module.css";

interface SettingsModalProps {
  modalOpen: boolean;
  setModalOpen: (open: boolean) => void;
  roomLock: string;
  setRoomLock: (lock: boolean) => Promise<void>;
}

export const SettingsModal = ({
  modalOpen,
  setModalOpen,
  roomLock,
  setRoomLock,
}: SettingsModalProps) => {
  const [updateTS, setUpdateTS] = useState(0);
  // The lock is stored as the locker's uid; until the account service lands
  // there are no uids, so the switch stays disabled with an honest label.
  const disableLocking = true;
  return (
    <Modal
      opened={modalOpen}
      onClose={() => setModalOpen(false)}
      centered
      title={"Settings"}
    >
      <div>
        <div className={styles.sectionHeader}>Room Settings</div>
        <SettingRow
          toggle
          name={`Lock Room`}
          description="Only the person who locked the room can control the video."
          checked={Boolean(roomLock)}
          disabled={disableLocking}
          onChange={(e) => setRoomLock(Boolean(e.currentTarget.checked))}
          label="requires login"
        />

        <div className={styles.sectionHeader} style={{ marginTop: "24px" }}>
          Local Settings
        </div>
        <SettingRow
          toggle
          updateTS={updateTS}
          name="Disable chat notification sound"
          description="Don't play a sound when a chat message is sent while you're on another tab"
          checked={Boolean(getCurrentSettings().disableChatSound)}
          disabled={false}
          onChange={(e) => {
            updateSettings(
              JSON.stringify({
                ...getCurrentSettings(),
                disableChatSound: e.currentTarget.checked,
              }),
            );
            setUpdateTS(Date.now());
          }}
        />
      </div>
    </Modal>
  );
};

const SettingRow = ({
  name,
  description,
  checked,
  disabled,
  onChange,
  content,
  helpIcon,
  toggle,
  label,
}: {
  name?: string;
  description?: React.ReactNode;
  checked?: boolean;
  disabled: boolean;
  updateTS?: number;
  onChange?: React.ChangeEventHandler<HTMLInputElement>;
  content?: React.ReactNode;
  helpIcon?: React.ReactNode;
  toggle?: boolean;
  label?: string;
}) => {
  return (
    <>
      <div
        style={{
          display: "flex",
          marginTop: "4px",
          width: "100%",
          position: "relative",
        }}
      >
        <div style={{ position: "absolute", top: 0, right: 0 }}>
          {label ? (
            <Badge size="xs" color="red">
              {label}
            </Badge>
          ) : null}
        </div>
        <div>
          {toggle && (
            <Switch
              label={name}
              description={description}
              checked={checked}
              disabled={disabled}
              onChange={onChange}
            />
          )}
          {content}
        </div>
        <div style={{ display: "flex", alignItems: "flex-end" }}>
          {helpIcon}
        </div>
      </div>
    </>
  );
};
