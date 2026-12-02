import React from "react";
import {
  debounce,
  getArchiveResults, // self-host patch: mix Archive files into the dropdown
  getMediaPathResults,
  getYouTubeResults,
  isHttp,
  isMagnet,
  isYouTube,
} from "../../utils/utils";
import { examples } from "../../utils/examples";
import ChatVideoCard from "../ChatVideoCard/ChatVideoCard";
import { YouTubeGrid } from "../YouTubeGrid/YouTubeGrid"; // self-host patch: tile-grid results screen (issue #6) — opens via Enter on a text query
import { IconLink, IconX } from "@tabler/icons-react";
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
      // self-host patch: mix YouTube and Archive results for text queries.
      // Relevance rule: if the query covers a large fraction of an Archive
      // filename (>= 50%), the Archive results are strongly matching and jump
      // to the top; short/vague queries keep Archive below YouTube.
      const [youtubeResults, archiveResults] = await Promise.all([
        getYouTubeResults(query),
        getArchiveResults(query),
      ]);
      const q = query.toLowerCase();
      const relevance = (r: SearchResult) => {
        const filename = (r.name.split("/").pop() ?? "").toLowerCase();
        return q.length / Math.max(filename.length, 1);
      };
      const strongArchive = archiveResults.filter((r) => relevance(r) >= 0.5);
      const weakArchive = archiveResults.filter((r) => relevance(r) < 0.5);
      items = strongArchive.length
        ? [...strongArchive, ...youtubeResults, ...weakArchive]
        : [...youtubeResults, ...archiveResults];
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
        leftSection={this.state.loading ? <Loader size="sm" /> : <IconLink />}
        placeholder="Enter video file URL, magnet link, YouTube link, or YouTube search term"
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
