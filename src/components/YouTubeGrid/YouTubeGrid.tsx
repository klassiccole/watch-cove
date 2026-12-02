// ─── WP: YouTube results grid ──────────────────────────────────────────────
// self-host patch (issue #6): full-screen tile grid for YouTube searches.
// Shows 50 results per page and lazy-loads the next page only when the user
// scrolls near the bottom, so the app stays fast: one API call at a time,
// lazy-decoded thumbnails, and nothing rendered until the grid is opened.
import React, { useEffect, useRef, useState } from "react";
import { Button, Loader, Modal, Text, ActionIcon } from "@mantine/core";
import { IconPlus, IconSearchOff } from "@tabler/icons-react";
import { decodeEntities, getYouTubeResultsPage } from "../../utils/utils";

export const YouTubeGrid = (props: {
  query: string;
  setMedia: (value: string) => void;
  playlistAdd: (value: string) => void;
  onClose: () => void;
}) => {
  const [items, setItems] = useState<SearchResult[]>([]);
  const [nextPageToken, setNextPageToken] = useState<string | undefined>();
  const [loading, setLoading] = useState(true);
  const [loadingMore, setLoadingMore] = useState(false);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  // Guards against firing another page request while one is already running,
  // or re-running the first page on re-renders
  const nextPageTokenRef = useRef<string | undefined>();
  const fetchingRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    setItems([]);
    setNextPageToken(undefined);
    nextPageTokenRef.current = undefined;
    setLoading(true);
    (async () => {
      try {
        const page = await getYouTubeResultsPage(props.query);
        if (!cancelled) {
          setItems(page.items);
          setNextPageToken(page.nextPageToken);
          nextPageTokenRef.current = page.nextPageToken;
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [props.query]);

  // Infinite scroll: observe a sentinel under the grid; when it becomes
  // visible, fetch the next page (one at a time)
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        if (
          entries.some((entry) => entry.isIntersecting) &&
          nextPageTokenRef.current &&
          !fetchingRef.current
        ) {
          const token = nextPageTokenRef.current;
          fetchingRef.current = true;
          setLoadingMore(true);
          getYouTubeResultsPage(props.query, token)
            .then((page) => {
              setItems((prev) => [...prev, ...page.items]);
              setNextPageToken(page.nextPageToken);
              nextPageTokenRef.current = page.nextPageToken;
            })
            .finally(() => {
              fetchingRef.current = false;
              setLoadingMore(false);
            });
        }
      },
      { rootMargin: "400px" }, // start fetching before the sentinel is actually reached
    );
    if (sentinelRef.current) {
      observer.observe(sentinelRef.current);
    }
    return () => observer.disconnect();
  }, [props.query, loading]);
  // self-host patch: depends on `loading` too — the sentinel only exists after the
  // first page renders, so an observer attached at mount would target null and
  // infinite scroll would never fire

  return (
    <Modal
      opened
      centered
      onClose={props.onClose}
      title={"YouTube results — " + props.query}
      size="min(95vw, 1200px)"
      styles={{ content: { maxHeight: "85vh" } }}
    >
      {loading ? (
        <div style={{ display: "flex", justifyContent: "center", padding: 40 }}>
          <Loader />
        </div>
      ) : items.length === 0 ? (
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "center",
            gap: 8,
            padding: 40,
            color: "var(--mantine-color-dimmed)",
          }}
        >
          <IconSearchOff size={32} />
          <Text>No results</Text>
        </div>
      ) : (
        <>
          {/* Responsive tile grid: thumbnails are lazy-loaded and async-decoded,
              so even a few hundred tiles don't block the main thread */}
          <div
            style={{
              overflowY: "auto",
              maxHeight: "calc(85vh - 110px)",
              display: "grid",
              gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))",
              gap: "12px",
              paddingRight: 4,
            }}
          >
            {items.map((result) => (
              <div
                key={result.url}
                onClick={() => {
                  props.setMedia(result.url);
                  props.onClose();
                }}
                style={{
                  cursor: "pointer",
                  background: "rgba(128,128,128,0.08)",
                  borderRadius: 8,
                  overflow: "hidden",
                  display: "flex",
                  flexDirection: "column",
                }}
                title={decodeEntities(result.name)}
              >
                <div
                  style={{
                    position: "relative",
                    aspectRatio: "16 / 9",
                    background: "rgba(0,0,0,0.3)",
                  }}
                >
                  <img
                    src={result.img}
                    alt={result.name}
                    loading="lazy"
                    decoding="async"
                    style={{
                      position: "absolute",
                      inset: 0,
                      width: "100%",
                      height: "100%",
                      objectFit: "cover",
                    }}
                  />
                  {/* Queue (add to playlist) without leaving the grid */}
                  <ActionIcon
                    variant="default"
                    style={{
                      position: "absolute",
                      top: 6,
                      right: 6,
                      background: "rgba(0,0,0,0.55)",
                    }}
                    title="Add to playlist"
                    onClick={(e) => {
                      e.stopPropagation();
                      props.playlistAdd(result.url);
                    }}
                  >
                    <IconPlus size={16} />
                  </ActionIcon>
                </div>
                <div
                  style={{
                    padding: "6px 8px",
                    fontSize: 13,
                    lineHeight: "17px",
                    // clamp titles to two lines so tiles stay uniform
                    display: "-webkit-box",
                    WebkitLineClamp: 2,
                    WebkitBoxOrient: "vertical",
                    overflow: "hidden",
                  }}
                >
                  {decodeEntities(result.name)}
                </div>
                <div
                  style={{
                    padding: "0 8px 8px",
                    fontSize: 11,
                    color: "var(--mantine-color-dimmed)",
                    whiteSpace: "nowrap",
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                  }}
                >
                  {result.channel}
                </div>
              </div>
            ))}
            <div ref={sentinelRef} style={{ gridColumn: "1 / -1", height: 1 }} />
          </div>
          <div
            style={{
              display: "flex",
              justifyContent: "center",
              padding: 12,
              minHeight: 48,
            }}
          >
            {loadingMore ? (
              <Loader size="sm" />
            ) : nextPageToken ? (
              <Text size="xs" c="dimmed">
                Scroll for more…
              </Text>
            ) : (
              <Text size="xs" c="dimmed">
                End of results
              </Text>
            )}
          </div>
        </>
      )}
      {/* Set-media happens on tile click; this button is only a hint for keyboard users */}
      <Button
        variant="subtle"
        fullWidth
        mt="xs"
        onClick={props.onClose}
      >
        Close
      </Button>
    </Modal>
  );
};
