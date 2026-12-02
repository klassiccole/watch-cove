import React from "react";
import {
  debounce,
  getArchiveResults, // self-host patch: mix Archive files into the dropdown
  getMediaPathResults,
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
  mediaPath: string | undefined;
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
    if (
      query === "" ||
      // Anything that doesn't pass this check we pass to YouTube as a search query
      (query && (isHttp(query) || isMagnet(query)))
    ) {
      if (!value && this.props.mediaPath) {
        items = await getMediaPathResults(this.props.mediaPath, "");
      }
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
    this.setState({
      loading: false,
      items,
    });
  };

  debouncedSearch = debounce(this.doSearch);

  onChange = (value: string) => {
    this.setState({ inputMedia: value }, this.debouncedSearch);
  };

  // self-host patch (issue #6): open the tile-grid results screen for a text
  // query (URLs/magnets play directly, they aren't searches). Triggered by Enter
  // on a text query; the ✕ button stays untouched
  openGrid = (query?: string) => {
    const q = query ?? this.state.inputMedia ?? "";
    if (q && !isHttp(q) && !isMagnet(q)) {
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
      <Autocomplete
        maxDropdownHeight={400}
        style={{ width: "100%" }}
        disabled={this.props.disabled}
        onChange={this.onChange}
        onFocus={(e: any) => {
          this.setState(
            {
              // Display the real string value (currentMedia) when focused
              inputMedia:
                isHttp(currentMedia) || isMagnet(currentMedia)
                  ? currentMedia
                  : getMediaDisplayName(currentMedia),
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
          // self-host patch: inside the form's left section — the link icon (or
          // loading spinner) behaves like the placeholder and disappears once you
          // start typing; the green square Search button is always visible and
          // opens the tile-grid results screen (URLs/magnets play directly)
          <div
            style={{
              display: "flex",
              alignItems: "center",
              gap: 4,
              justifyContent: "flex-end",
              width: "100%",
            }}
          >
            {this.state.loading ? (
              <Loader size="sm" />
            ) : (
              this.state.inputMedia === undefined && (
                <IconLink style={{ opacity: 0.6 }} size={18} />
              )
            )}
            <ActionIcon
              color="blue"
              variant="filled"
              // self-host patch: keep the input focused when the button is pressed —
              // otherwise mousedown blurs the field, onBlur wipes inputMedia, and
              // the click handler reads an empty query (grid silently no-ops)
              onMouseDown={(e: any) => e.preventDefault()}
              onClick={(e: any) => {
                e.stopPropagation();
                const query = this.state.inputMedia ?? "";
                if (query && (isHttp(query) || isMagnet(query))) {
                  this.setMediaAndClose(query); // URLs/magnets play directly
                } else {
                  this.openGrid(); // text query (or empty) opens the tile-grid screen
                }
              }}
              title="Search"
              disabled={this.props.disabled}
            >
              <IconSearch />
            </ActionIcon>
          </div>
        }
        placeholder="Enter video file URL, magnet link, YouTube link, or YouTube search term"
        leftSectionWidth={82}
        value={
          this.state.inputMedia !== undefined
            ? this.state.inputMedia
            : getMediaDisplayName(currentMedia)
        }
        renderOption={renderOption}
        data={this.state.items.map((item) => item.url)}
        filter={({ options }) => options}
      />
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
