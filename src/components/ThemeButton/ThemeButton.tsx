// ─── WP: theme selector button ────────────────────────────────────────────
// self-host patch: opens a small menu to pick one of the color palettes.
// Same footprint as the invite button (36px ActionIcon), placed beside it in
// the username row on desktop and mobile alike.
import React from "react";
import { ActionIcon, Menu, Text } from "@mantine/core";
import { IconPalette } from "@tabler/icons-react";
import { WP_THEMES, useWpTheme } from "../../utils/themes";

export const ThemeButton = () => {
  const { themeName, setThemeName } = useWpTheme();
  return (
    <Menu withinPortal position="bottom-end">
      <Menu.Target>
        <ActionIcon
          size="36px"
          color="red"
          title="Color theme"
        >
          <IconPalette />
        </ActionIcon>
      </Menu.Target>
      <Menu.Dropdown>
        <Menu.Label>Pick a color scheme</Menu.Label>
        {Object.entries(WP_THEMES).map(([name, t]) => (
          <Menu.Item
            key={name}
            leftSection={
              <span style={{ display: "flex", gap: 3 }}>
                <span
                  style={{
                    width: 12,
                    height: 12,
                    borderRadius: "50%",
                    background: t.primary,
                    display: "inline-block",
                  }}
                />
                <span
                  style={{
                    width: 12,
                    height: 12,
                    borderRadius: "50%",
                    background: t.secondary,
                    display: "inline-block",
                  }}
                />
              </span>
            }
            rightSection={themeName === name ? <Text size="xs">✓</Text> : undefined}
            onClick={() => setThemeName(name)}
          >
            {t.label}
          </Menu.Item>
        ))}
      </Menu.Dropdown>
    </Menu>
  );
};
