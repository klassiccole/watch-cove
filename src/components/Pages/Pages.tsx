import React from "react";

const mdStyle: React.CSSProperties = {
  maxWidth: "100vw",
  width: "800px",
  padding: "10px",
};

// Static pages for watch-cove (self-hosted). Rewritten from upstream's hosted-service
// copy — no accounts, subscriptions, or virtual browsers in this fork.

export const Privacy = () => {
  return (
    <div style={mdStyle}>
      <pre style={{ whiteSpace: "pre-wrap" }}>
        {`
Privacy Policy
====

Rooms
----
- Rooms are temporary and exist in memory only; they disappear when the server restarts or when everyone leaves.
- We do not log the content/URL history of rooms (aside from the chat message indication).

Personal Information
----
- No account or registration is required. You pick a display name (or an auto-generated one) that is shown to others in the room; it is stored only in your browser.
- Room passwords you choose to set are stored in your browser's local storage on your own device.
- We do not sell personal information to third parties.

Feedback
----
- The "Found a problem?" button submits a GitHub issue on this project's repository, along with the optional diagnostics you choose to include.

YouTube
----
- The service provides the ability to search and play YouTube videos. Google/YouTube may use data provided to the search service in accordance with the [Google Privacy Policy](https://policies.google.com/privacy).
`}
      </pre>
    </div>
  );
};

export const Terms = () => {
  return (
    <div style={mdStyle}>
      <pre style={{ whiteSpace: "pre-wrap" }}>
        {`
Terms of Service
====
By using this service you agree to the following terms:
- You are over 13 years of age
- Your use of the service may be terminated if you are found to be sharing illegal or infringing content and we receive a notice under the DMCA.
- The service provides no guarantee of uptime or availability
- You use the service at your own risk of encountering objectionable content, as we do not actively moderate rooms unless content is found to be illegal or infringing

YouTube
----
The service provides the ability to search and play YouTube videos. By using the YouTube search you agree to the [YouTube Terms of Service](https://www.youtube.com/t/terms).
`}
      </pre>
    </div>
  );
};

export const FAQ = () => {
  return (
    <div style={mdStyle}>
      <pre style={{ whiteSpace: "pre-wrap" }}>
        {`
FAQ
====
How come I'm not getting any audio when screensharing?
----
To share audio, you must be using Chrome/Edge and sharing a tab or desktop.

Is there a limit to how many people can be in a room?
----
There isn't a hard limit, although rooms haven't been tested with more than 15 people or so. Screensharing and filesharing rely on one person uploading to everyone else, so it may not work well with large room sizes.

How do I watch a file that's on my computer?
----
Use the File button next to the URL bar. The file streams from your device to everyone in the room, so keep the tab open while it plays.

`}
      </pre>
    </div>
  );
};
