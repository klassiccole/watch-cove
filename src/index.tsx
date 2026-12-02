import "@mantine/core/styles.css";
import "./index.css";

import React, { lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Route, Redirect } from "react-router-dom";

import { App } from "./components/App/App";
// self-host patch: Home import removed (landing page replaced by room1 redirect)
import { Privacy, Terms, FAQ } from "./components/Pages/Pages";
import { TopBar } from "./components/TopBar/TopBar";
import { Footer } from "./components/Footer/Footer";
import { softWhite } from "./utils/utils";
import { DEFAULT_STATE, MetadataContext } from "./MetadataContext";
import { WpThemeProvider } from "./utils/themes"; // self-host patch: selectable palettes


const Debug = lazy(() => import("./components/Debug/Debug"));

// Redirect old-style URLs
if (window.location.hash && window.location.pathname === "/") {
  const hashRoomId = window.location.hash.substring(1);
  window.location.href = "/watch/" + hashRoomId;
}

class WatchCove extends React.Component {
  public state = DEFAULT_STATE;
  render() {
    return (
      // <React.StrictMode>
      <MetadataContext.Provider value={this.state}>
          <BrowserRouter>
            <Route
              path="/"
              exact
              render={(props) => {
                // self-host patch: skip landing page, go straight to room1
                return <Redirect to="/watch/room1" />;
              }}
            />
            <Route
              path="/watch/:roomId"
              exact
              render={(props) => {
                return <App urlRoomId={props.match.params.roomId} />;
              }}
            />
            <Route
              path="/r/:vanity"
              exact
              render={(props) => {
                return <App vanity={props.match.params.vanity} />;
              }}
            />
            <Route path="/terms">
              <TopBar />
              <Terms />
              <Footer />
            </Route>
            <Route path="/privacy">
              <TopBar />
              <Privacy />
              <Footer />
            </Route>
            <Route path="/faq">
              <TopBar />
              <FAQ />
              <Footer />
            </Route>
            <Route path="/debug">
              <TopBar />
              <Suspense fallback={null}>
                <Debug />
              </Suspense>
              <Footer />
            </Route>
          </BrowserRouter>
        </MetadataContext.Provider>
      // </React.StrictMode>
    );
  }
}
const container = document.getElementById("root");
const root = createRoot(container!);
root.render(
  // self-host patch: theme provider wraps the app (palettes selectable live)
  <WpThemeProvider>
    <WatchCove />
  </WpThemeProvider>
);
