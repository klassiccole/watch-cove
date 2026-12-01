// self-host patch: Archive — browse video files on the server and queue them
import React, { useCallback, useEffect, useState } from "react";
import { Button, Loader, Modal, Text, UnstyledButton } from "@mantine/core";
import {
  IconArrowBackUp,
  IconFolderFilled,
  IconMovie,
  IconPlaylistAdd,
} from "@tabler/icons-react";

import { isMobile } from "../../utils/utils"; // self-host patch

const serverPath = window.location.origin;

export const ArchiveModal = (props: {
  opened: boolean;
  onClose: () => void;
  setMedia: (value: string) => void;
  playlistAdd: (value: string) => void;
}) => {
  const [relPath, setRelPath] = useState("");
  const [folders, setFolders] = useState<string[]>([]);
  const [files, setFiles] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (path: string) => {
    setLoading(true);
    setError("");
    try {
      const resp = await fetch(
        serverPath + "/archive/list?path=" + encodeURIComponent(path),
      );
      if (!resp.ok) {
        setError("Couldn't read that folder.");
        return;
      }
      const data = await resp.json();
      setFolders(data.folders ?? []);
      setFiles(data.files ?? []);
      setRelPath(data.path ?? "");
    } catch (e) {
      setError("Couldn't reach the server.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (props.opened) {
      load("");
    }
  }, [props.opened, load]);

  const fileUrl = (name: string) => {
    const full = relPath ? relPath + "/" + name : name;
    return serverPath + "/archive/file?path=" + encodeURIComponent(full);
  };

  const parentPath = () => {
    const idx = relPath.lastIndexOf("/");
    return idx === -1 ? "" : relPath.slice(0, idx);
  };

  return (
    <Modal
      opened={props.opened}
      onClose={props.onClose}
      title="Archive"
      centered
      size="auto"
    >
      {/* self-host patch: fit the phone — no forced minWidth on mobile, names truncate */}
      <div
        style={{
          minWidth: isMobile() ? 0 : 420,
          maxWidth: 640,
          width: "100%",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "8px",
            marginBottom: "8px",
          }}
        >
          <Button
            variant="default"
            size="compact-sm"
            leftSection={<IconArrowBackUp size={14} />}
            disabled={!relPath}
            onClick={() => load(parentPath())}
          >
            Up
          </Button>
          <Text size="sm" c="dimmed" style={{ wordBreak: "break-all" }}>
            /{relPath}
          </Text>
        </div>
        {loading && (
          <div style={{ padding: "16px", textAlign: "center" }}>
            <Loader size="sm" />
          </div>
        )}
        {error && (
          <Text size="sm" c="red" style={{ padding: "8px" }}>
            {error}
          </Text>
        )}
        {!loading && !error && (
          <div style={{ maxHeight: 400, overflowY: "scroll" }}>
            {folders.length === 0 && files.length === 0 && (
              <Text size="sm" c="dimmed" style={{ padding: "8px" }}>
                No playable video files here.
              </Text>
            )}
            {folders.map((folder) => (
              <UnstyledButton
                key={"f" + folder}
                onClick={() => load(relPath ? relPath + "/" + folder : folder)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  width: "100%",
                  padding: "6px 8px",
                  borderRadius: "4px",
                }}
              >
                <IconFolderFilled color="orange" />
                <Text size="sm">{folder}/</Text>
              </UnstyledButton>
            ))}
            {files.map((file) => (
              <div
                key={"v" + file}
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: "8px",
                  padding: "6px 8px",
                  borderRadius: "4px",
                }}
              >
                <IconMovie color="dodgerblue" />
                <UnstyledButton
                  onClick={() => {
                    props.playlistAdd(fileUrl(file));
                    props.onClose();
                  }}
                  style={{
                    flex: "1 1 0",
                    minWidth: 0,
                    textAlign: "left",
                  }}
                >
                  <Text
                    size="sm"
                    style={{
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {file}
                  </Text>
                </UnstyledButton>
                <Button
                  size="compact-xs"
                  variant="light"
                  leftSection={<IconPlaylistAdd size={12} />}
                  onClick={() => {
                    props.playlistAdd(fileUrl(file));
                    props.onClose();
                  }}
                >
                  Queue
                </Button>
                <Button
                  size="compact-xs"
                  variant="light"
                  onClick={() => {
                    props.setMedia(fileUrl(file));
                    props.onClose();
                  }}
                >
                  Play now
                </Button>
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
};
