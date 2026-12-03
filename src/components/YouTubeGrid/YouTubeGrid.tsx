// ─── WP: YouTube results grid ──────────────────────────────────────────────
// self-host patch (issue #6): tile-grid screen for YouTube searches. Shows 50
// results per page and lazy-loads the next page only when the user scrolls
// near the bottom, so the app stays fast: one API call at a time, lazy-decoded
// thumbnails, and nothing fetched until the grid is opened. Has its own search
// box, so it doubles as a browse window when opened without a query.
import React, { useEffect, useRef, useState } from "react";
import { ActionIcon, Button, Loader, Modal, Text, TextInput } from "@mantine/core";
import { IconPlus, IconSearch, IconSearchOff } from "@tabler/icons-react";
import { debounce, decodeEntities, getYouTubeResultsPage } from "../../utils/utils";
// SearchResult is an ambient global type (global.d.ts)

export const YouTubeGrid = (props: {
  query?: string;
  setMedia: (value: string) => void;
  playlistAdd: (value: string) => void;
  onClose: () => void;
}) => {
  // The query actually searched (drives fetching); `searchInput` mirrors the box
  const [searchQuery, setSearchQuery] = useState(props.query ?? "");
  const [searchInput, setSearchInput] = useState(props.query ?? "");
  const [items, setItems] = useState<SearchResult[]>([]);
  const [nextPageToken, setNextPageToken] = useState<string | undefined>();
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [errored, setErrored] = useState(false);
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  // Guards against firing another page request while one is already running
  const nextPageTokenRef = useRef<string | undefined>();
  const fetchingRef = useRef(false);
  // Bump per new search; late responses from an older query are discarded
  const requestRef = useRef(0);

  const runSearch = async (q: string) => {
    if (!q) {
      // Empty = browse mode: nothing to fetch until the user types
      setItems([]);
      setNextPageToken(undefined);
      nextPageTokenRef.current = undefined;
      setLoading(false);
      setErrored(false);
      return;
    }
    const reqId = ++requestRef.current;
    setLoading(true);
    setErrored(false);
    try {
      const page = await getYouTubeResultsPage(q);
      if (reqId !== requestRef.current) {
        return; // a newer search superseded this one
      }
      setItems(page.items);
      setNextPageToken(page.nextPageToken);
      nextPageTokenRef.current = page.nextPageToken;
    } catch (e) {
      // self-host patch: transient API failure / rate limit — say so instead of
      // claiming there are no results
      if (reqId === requestRef.current) {
        setErrored(true);
      }
    } finally {
      if (reqId === requestRef.current) {
        setLoading(false);
      }
    }
  };

  useEffect(() => {
    runSearch(searchQuery);
  }, [searchQuery]);

  const debouncedSetSearch = debounce((value: string) => {
    setSearchQuery(value);
  }, 500);

  // Infinite scroll: observe a sentinel under the grid; when it becomes
  // visible, fetch the next page (one at a time)
  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        if (
          entries.some((entry) => entry.isIntersecting) &&
          searchQuery &&
          nextPageTokenRef.current &&
          !fetchingRef.current
        ) {
          const token = nextPageTokenRef.current;
          fetchingRef.current = true;
          setLoadingMore(true);
          getYouTubeResultsPage(searchQuery, token)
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
  }, [searchQuery, loading]);
  // self-host patch: depends on `loading` too — the sentinel only exists after the
  // first page renders, so an observer attached at mount would target null and
  // infinite scroll would never fire

  return (
    <Modal
      opened
      centered
      onClose={props.onClose}
      size="min(95vw, 1200px)"
      // self-host patch: one scroll region only — the body scrolls; the search box
      // lives in the header so it stays visible. Previously both the content AND
      // the tile container scrolled (scroll-within-a-scroll).
      title={searchQuery ? "YouTube results — " + searchQuery : "Browse YouTube"}
      styles={{
        // self-host patch: the ✕ aligns with the title because the header is just
        // the title; the search box lives in the body as a sticky element so it
        // stays pinned while the tiles scroll
        title: { flex: 1, minWidth: 0 },
        header: { padding: "16px 16px 12px" },
        content: {
          maxHeight: "85vh",
          display: "flex",
          flexDirection: "column",
        },
        body: { overflowY: "auto", padding: "16px", minHeight: 0 },
      }}
    >
      {/* self-host patch: sticky search — stays visible while tiles scroll,
          spans the full body width (negative margins cancel the body padding) */}
      <div
        style={{
          position: "sticky",
          top: "-16px",
          zIndex: 5,
          background: "var(--mantine-color-body)",
          margin: "-16px -16px 12px",
          padding: "12px 16px",
        }}
      >
        <TextInput
          style={{ width: "100%" }}
          autoComplete="off"
          placeholder="Search YouTube…"
          value={searchInput}
          onChange={(e) => {
            const value = e.currentTarget.value;
            setSearchInput(value);
            debouncedSetSearch(value);
          }}
          leftSection={<IconSearch size={18} />}
          autoFocus={!searchQuery}
        />
      </div>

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
          {errored ? (
            <>
              <Text>
                YouTube search is temporarily unavailable — try again in a moment.
              </Text>
              <Button
                variant="default"
                mt="xs"
                onClick={() => runSearch(searchQuery)}
              >
                Try again
              </Button>
            </>
          ) : (
            <Text>
              {searchQuery ? "No results" : "Type above to search YouTube"}
            </Text>
          )}
        </div>
      ) : (
        <>
          {/* Responsive tile grid: thumbnails are lazy-loaded and async-decoded,
              so even a few hundred tiles don't block the main thread */}
          {/* self-host patch: no overflow here — the modal body is the single
              scroll region */}
          <div
            style={{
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
                {/* self-host patch: fixed 2-line block so every tile is the same
                    height regardless of title length */}
                <div
                  style={{
                    padding: "6px 8px 0",
                    fontSize: 13,
                    lineHeight: "17px",
                    height: "40px",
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
                    padding: "2px 8px 8px",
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
    </Modal>
  );
};
