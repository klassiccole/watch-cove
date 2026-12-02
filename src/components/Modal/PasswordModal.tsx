import React, { useCallback } from "react";
import { Modal, PasswordInput, ActionIcon } from "@mantine/core";
import { IconKey } from "@tabler/icons-react";
import { addAndSavePassword } from "../../utils/utils";

export const PasswordModal = ({ roomId }: { roomId: string }) => {
  const setPassword = useCallback(() => {
    const password = (
      document.getElementById("roomPassword") as HTMLInputElement
    )?.value;
    addAndSavePassword(roomId, password);
    window.location.reload();
  }, [roomId]);
  return (
    <Modal
      onClose={() => {}}
      withCloseButton={false}
      opened
      centered
      size="md"
      title="This room requires a password"
    >
      <PasswordInput
        id="roomPassword"
        onKeyDown={(e: any) => e.key === "Enter" && setPassword()}
        rightSection={
          <ActionIcon onClick={setPassword}>
            <IconKey size={16} />
          </ActionIcon>
        }
      />
    </Modal>
  );
};
