import React from "react";
import { Modal, Button } from "@mantine/core";
import { IconRefresh } from "@tabler/icons-react";

// self-host patch: "Go to home" button removed (only retry), and the buttons
// use the theme's primary accent color (color="blue" = primary palette)
export const ErrorModal = ({ error }: { error: string }) => {
  return (
    <Modal opened onClose={() => {}} title={error} centered>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "center",
          gap: "8px",
        }}
      >
        <Button
          size="xl"
          color="blue"
          onClick={() => {
            window.location.reload();
          }}
          leftSection={<IconRefresh />}
        >
          Try again
        </Button>
      </div>
    </Modal>
  );
};
