import React from "react";
import {
  debounce,
  getArchiveResults, // self-host patch: mix Archive files into the dropdown
  getYouTubeResults, // self-host patch: scrolling search dropdown (YouTube results)
  isHttp,
  isMagnet,
  isYouTube,
} from "../../utils/utils";
import { examples } from "../../utils/examples";
import ChatVideoCard from "../ChatVideoCard/ChatVideoCard";
import { YouTubeGrid } from "../YouTubeGrid/YouTubeGrid"; // self-host patch: tile-grid results screen (issue #6) — opens via Enter on a text query
import { IconLink, IconSearch, IconX } from "@tabler/icons-react";
import {
  ActionIcon,
  Autocomplete,
  Loader,
  type AutocompleteProps,
} from "@mantine/core";

type ComboBoxProps = {
  roomSetMedia: (value: string) => void;
  playlistAdd: (value: string) => void;
  roomMedia: string;
  getMediaDisplayName: (input: string) => string;
  disabled?: boolean;
};

type ComboBoxState = {
  inputMedia?: string;
  items: SearchResult[];
  loading: boolean;
  // self-host patch (issue #6): the tile-grid results screen. Holds the query it
  // was opened with, so the field's blur-clearing doesn't affect it
  gridQuery?: string;
};

export class ComboBox extends React.Component<ComboBoxProps, ComboBoxState> {
  state: ComboBoxState = {
    inputMedia: undefined as string | undefined,
    items: [] as SearchResult[],
    loading: false,
  };

  setMediaAndClose = (value: string) => {
    this.props.roomSetMedia(value);
    this.setState({ inputMedia: undefined, items: [] });
  };

  doSearch = async () => {
    const value = this.state.inputMedia;
    this.setState({ loading: true });
    const query: string = value || "";
    let items = examples;
    try {
      // (body moved below so API failures degrade gracefully instead of an
      // unhandled rejection leaving the dropdown stale)
    if (
      query === "" ||
      // Anything that doesn't pass this check we pass to YouTube as a search query
      (query && (isHttp(query) || isMagnet(query)))
    ) {
      // (mediaPath branch removed with the postgres persistence — empty input
      // falls through to the default `examples` list)
      if (query) {
        let type: SearchResult["type"] = "file";
        if (isYouTube(query)) {
          type = "youtube";
        }
        if (isMagnet(query)) {
          type = "magnet";
        }
        // Create entry from user input
        items = [
          {
            name: query,
            type,
            url: query,
            duration: 0,
          },
        ];
      }
    } else {
      // self-host patch: scrolling search dropdown restored — YouTube results plus
      // Archive file matches in one list (archive files whose name strongly matches
      // the query rank above YouTube). The tile-grid screen (green search button /
      // Enter) remains the deep-results view.
      const [ytResults, archiveResults] = await Promise.all([
        getYouTubeResults(query),
        getArchiveResults(query),
      ]);
      const words = query.toLowerCase().split(/\s+/).filter(Boolean);
      const strongArchive = archiveResults.filter((r: SearchResult) => {
        const name = (r.name || "").toLowerCase();
        if (!name || words.length === 0) {
          return false;
        }
        const covered = words.filter((w) => name.includes(w)).length;
        return covered / words.length >= 0.5;
      });
      const restArchive = archiveResults.filter(
        (r: SearchResult) => !strongArchive.includes(r),
      );
      items = [...strongArchive, ...ytResults, ...restArchive];
      }
    } catch (e) {
      // self-host patch: YouTube API failure (daily quota / rate limit) — degrade
      // gracefully instead of an unhandled rejection leaving a stale dropdown
      console.warn("search failed:", e);
      items = [];
    } finally {
      this.setState({ loading: false, items });
    }
  };

  debouncedSearch = debounce(this.doSearch);

  onChange = (value: string) => {
    this.setState({ inputMedia: value }, this.debouncedSearch);
  };

  // self-host patch (issue #6): open the tile-grid results screen. With a text
  // query it searches right away; with an empty query it opens as a browse
  // window with its own search box. URLs/magnets play directly instead.
  openGrid = (query?: string) => {
    const q = query ?? this.state.inputMedia ?? "";
    if (!q || (!isHttp(q) && !isMagnet(q))) {
      this.setState({ gridQuery: q, inputMedia: undefined, items: [] });
    }
  };

  render() {
    const { roomMedia: currentMedia, getMediaDisplayName } = this.props;
    const renderOption: AutocompleteProps["renderOption"] = ({ option }) => {
      const video = this.state.items.find((item) => item.url === option.value);
      return (
        <div
          key={option.value}
          onClick={(e) => this.setMediaAndClose(option.value)}
          style={{ width: "100%" }}
        >
          {video && (
            <ChatVideoCard
              video={video}
              index={0}
              onPlaylistAdd={this.props.playlistAdd}
            />
          )}
        </div>
      );
    };
    return (
      <>
      {/* self-host patch: green square Search button sits left of the URL bar as
          its own uniform square — opens the tile-grid browse/search window; the
          URL bar keeps the quick scrolling dropdown */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 4,
          width: "100%",
        }}
      >
      <ActionIcon
        color="blue"
        variant="filled"
        size="36px" // self-host patch: 36px is the page-wide uniform height (input, buttons, icons)
        title="Browse / search YouTube"
        disabled={this.props.disabled}
        onMouseDown={(e: any) => e.preventDefault()}
        onClick={(e: any) => {
          e.stopPropagation();
          // self-host patch (issue feedback): the magnifier ALWAYS opens the
          // YouTube browse/search window — it used to replay the current video
          // or play a pasted URL directly, which made the button unreliable
          let query =
            this.state.inputMedia !== undefined
              ? this.state.inputMedia
              : "";
          // self-host patch (token-leak fix): the untouched focused field shows
          // the current media's display name — that's not a search, browse instead
          if (currentMedia && query === getMediaDisplayName(currentMedia)) {
            query = "";
          }
          this.openGrid(query); // typed text searches, empty → browse window
        }}
      >
        <IconSearch />
      </ActionIcon>
      <Autocomplete
        maxDropdownHeight={400}
        style={{ width: "100%" }}
        // self-host patch: the browser's own autofill dropdown otherwise offers
        // previously-pasted page URLs here — this field is for media URLs only
        autoComplete="off"
        disabled={this.props.disabled}
        onChange={this.onChange}
        onFocus={(e: any) => {
          this.setState(
            {
              // self-host patch (token-leak fix): always show the FRIENDLY name on
              // focus — the old isHttp preference put raw proxied URLs (which carry
              // signed playback tokens) into the field, where the hover tooltip
              // exposed them. getMediaDisplayName falls through to the raw URL for
              // plain links, so nothing else changes visually
              inputMedia: getMediaDisplayName(currentMedia),
            },
            () => {
              if (
                !this.state.inputMedia ||
                (this.state.inputMedia &&
                  (isHttp(this.state.inputMedia) ||
                    isMagnet(this.state.inputMedia)))
              ) {
                this.doSearch();
              }
              e.target.select();
            },
          );
        }}
        onBlur={() => {
          this.setState({
            inputMedia: undefined,
            items: [],
          });
        }}
        onKeyDown={(e: any) => {
          if (e.key === "Enter") {
            // self-host patch (issue #6): Enter on a text query opens the tile-grid
            // results screen; URLs/magnets still play directly. Capture the query
            // BEFORE blur() — blurring wipes inputMedia via onBlur, so reading it
            // afterwards silently no-ops the grid
            const query = this.state.inputMedia ?? "";
            // self-host patch (token-leak fix): the untouched focused field shows
            // the current media's FRIENDLY display name — Enter on that replays
            // the current media (display names aren't always playable URLs, e.g.
            // torrent display names)
            if (currentMedia && query === getMediaDisplayName(currentMedia)) {
              e.target.blur();
              this.setMediaAndClose(currentMedia);
              return;
            }
            e.target.blur();
            if (query && !isHttp(query) && !isMagnet(query)) {
              this.setState({ gridQuery: query, inputMedia: undefined, items: [] });
            } else {
              this.setMediaAndClose(query);
            }
          }
        }}
        rightSection={
          <ActionIcon
            color="red"
            onClick={(e: any) => this.setMediaAndClose("")}
            title="Clear"
          >
            <IconX />
          </ActionIcon>
        }
        leftSection={
          // self-host patch: the link icon (or loading spinner) disappears exactly
          // when the placeholder does — once there's text in the field — not merely
          // when the field is focused
          this.state.loading ? (
            <Loader size="sm" />
          ) : this.state.inputMedia ? (
            undefined
          ) : (
            <IconLink style={{ opacity: 0.6 }} size={18} />
          )
        }
        placeholder="Enter video file URL, magnet link, YouTube link, or YouTube search term"
        leftSectionWidth={34}
        value={
          this.state.inputMedia !== undefined
            ? this.state.inputMedia
            : getMediaDisplayName(currentMedia)
        }
        renderOption={renderOption}
        data={this.state.items.map((item) => item.url)}
        filter={({ options }) => options}
      />
      </div>
      {/* self-host patch (issue #6): tile-grid results screen */}
      {this.state.gridQuery !== undefined && (
        <YouTubeGrid
          query={this.state.gridQuery}
          setMedia={this.props.roomSetMedia}
          playlistAdd={this.props.playlistAdd}
          onClose={() => this.setState({ gridQuery: undefined })}
        />
      )}
    </>
    );
  }
}
