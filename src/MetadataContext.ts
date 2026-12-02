import React from "react";

// Minimal metadata passed down through the app. Originally backed by firebase
// auth + the hosted-service /metadata endpoint; watch-cove has no accounts yet.
// A future account service can populate `user` here (uid/displayName/photoURL).
export const DEFAULT_STATE = {
  user: undefined as
    | { uid: string; displayName?: string; photoURL?: string }
    | undefined,
  // No subscriber tiers in watch-cove — everything is enabled for everyone.
  isSubscriber: true as boolean | undefined,
  streamPath: undefined as string | undefined,
  beta: false,
};

export const MetadataContext = React.createContext(DEFAULT_STATE);
