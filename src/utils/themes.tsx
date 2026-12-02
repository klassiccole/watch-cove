// ─── WP: theme system ──────────────────────────────────────────────────────
// self-host patch: selectable color palettes. Every accent-driven element reads
// Mantine palettes remapped at the provider level: "blue" and "green" = primary
// accent (accents and success popups), "red" and "yellow" = secondary accent
// (danger highlights, error and warning popups) — so alerts and toasts follow
// the selected palette live. Neutral greys and the dark background are constant
// (no light themes).

import React, { createContext, useContext, useMemo, useState } from "react";
import { createTheme, MantineProvider } from "@mantine/core";
import { softWhite } from "./utils";

export type WpTheme = { label: string; primary: string; secondary: string };

// self-host patch: Emerald is the default palette (matches recollective, the
// companion app); Ember and the others remain selectable
export const WP_THEMES: Record<string, WpTheme> = {
  emerald: { label: "Emerald", primary: "#34D399", secondary: "#0F766E" },
  ember: { label: "Ember", primary: "#FF8A3D", secondary: "#B3261E" },
  ocean: { label: "Ocean", primary: "#22D3EE", secondary: "#1D4ED8" },
  violet: { label: "Violet", primary: "#A78BFA", secondary: "#C026D3" },
  slate: { label: "Slate", primary: "#CBD5E1", secondary: "#64748B" },
};

const STORAGE_KEY = "watchpirate-theme";

export const getSavedThemeName = (): string => {
  const raw = window.localStorage.getItem(STORAGE_KEY) ?? "";
  return WP_THEMES[raw] ? raw : "emerald";
};

export const setSavedThemeName = (name: string) => {
  if (WP_THEMES[name]) {
    window.localStorage.setItem(STORAGE_KEY, name);
  }
};

// Generate a 10-shade Mantine ramp from one hex color (index 6 = the base color,
// lighter toward 0, darker toward 9 — Mantine's shade convention).
function shadeRamp(hex: string): string[] {
  const clean = hex.replace("#", "");
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const mix = (target: number, t: number) => {
    const m = (c: number) => Math.round(c + (target - c) * t);
    const to2 = (n: number) => n.toString(16).padStart(2, "0");
    return `#${to2(m(r))}${to2(m(g))}${to2(m(b))}`;
  };
  const ramp: string[] = [];
  for (let i = 0; i < 10; i++) {
    if (i === 6) {
      ramp.push(hex);
    } else if (i < 6) {
      ramp.push(mix(248, ((6 - i) / 6) * 0.85));
    } else {
      ramp.push(mix(10, ((i - 6) / 3) * 0.8));
    }
  }
  // Mantine expects a 10-tuple
  return ramp as unknown as [
    string,
    string,
    string,
    string,
    string,
    string,
    string,
    string,
    string,
    string,
  ];
}

export function buildWpTheme(themeName: string) {
  const t = WP_THEMES[themeName] ?? WP_THEMES.ember;
  return createTheme({
    white: softWhite,
    primaryColor: "blue",
    colors: {
      blue: shadeRamp(t.primary) as unknown as [string, string, string, string, string, string, string, string, string, string], // primary accent
      red: shadeRamp(t.secondary) as unknown as [string, string, string, string, string, string, string, string, string, string], // secondary accent
      // self-host patch: stock Mantine green/yellow aren't palette-driven, which left
      // the success toast and warning banners looking default-yellow/green in every
      // palette — remap them onto the palette too (success = primary, warning = secondary)
      green: shadeRamp(t.primary) as unknown as [string, string, string, string, string, string, string, string, string, string],
      yellow: shadeRamp(t.secondary) as unknown as [string, string, string, string, string, string, string, string, string, string],
    },
  });
}

type ThemeContextValue = {
  themeName: string;
  setThemeName: (name: string) => void;
};

export const ThemeContext = createContext<ThemeContextValue>({
  themeName: "ember",
  setThemeName: () => {},
});

export const useWpTheme = () => useContext(ThemeContext);

// Wraps the app; holds the selected theme and rebuilds the Mantine theme live
export function WpThemeProvider({ children }: { children: React.ReactNode }) {
  const [themeName, setThemeNameState] = useState(getSavedThemeName());
  const theme = useMemo(() => buildWpTheme(themeName), [themeName]);
  const value = useMemo(
    () => ({
      themeName,
      setThemeName: (name: string) => {
        setSavedThemeName(name);
        setThemeNameState(name);
      },
    }),
    [themeName],
  );
  return (
    <ThemeContext.Provider value={value}>
      <MantineProvider theme={theme} forceColorScheme="dark">
        {children}
      </MantineProvider>
    </ThemeContext.Provider>
  );
}
