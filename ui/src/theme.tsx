import { useMemo } from "react";
import { createTheme } from "@material-ui/core/styles";
import type { Theme } from "@material-ui/core/styles";
import type { PaletteOptions } from "@material-ui/core/styles/createPalette";
import useMediaQuery from "@material-ui/core/useMediaQuery";
import type { TaskState } from "./types/taskState";

interface ChartColors {
  queueSize: Record<TaskState, string>;
  metrics: readonly [string, ...string[]];
}

declare module "@material-ui/core/styles/createTheme" {
  interface Theme {
    chartColors: ChartColors;
    syntaxPalette: "light" | "dark" | "dracula";
  }

  interface ThemeOptions {
    chartColors?: Theme["chartColors"];
    syntaxPalette?: Theme["syntaxPalette"];
  }
}

interface ThemeDefinition {
  label: string;
  palette: PaletteOptions & {
    type: "light" | "dark";
    primary: { main: string };
  };
  chartColors: ChartColors;
  syntaxPalette: Theme["syntaxPalette"];
}

const systemTheme = "system";

const themeDefinitions = {
  light: {
    label: "Light",
    palette: {
      type: "light",
      primary: { main: "#345ece", contrastText: "#ffffff" },
      secondary: { main: "#147355", contrastText: "#ffffff" },
      background: { default: "#f5f7f9" },
      success: { main: "#277d31" },
      error: { main: "#c62828" },
      warning: { main: "#a84612" },
    },
    chartColors: {
      queueSize: {
        active: "#1967d2",
        pending: "#4076b6",
        aggregating: "#ae591d",
        scheduled: "#947100",
        retry: "#c3377c",
        archived: "#8e4875",
        completed: "#278238",
      },
      metrics: ["#1967d2", "#417d9e", "#0a417a", "#8464a0", "#a55769", "#323232"],
    },
    syntaxPalette: "light",
  },
  dark: {
    label: "Dark",
    palette: {
      type: "dark",
      primary: { main: "#8daaff", contrastText: "#171717" },
      secondary: { main: "#97fbd1", contrastText: "#171717" },
      background: { default: "#303030" },
      success: { main: "#81c784" },
      error: { main: "#ff8585" },
    },
    chartColors: {
      queueSize: {
        active: "#84abff",
        pending: "#8ad9ff",
        aggregating: "#ffa95e",
        scheduled: "#fdd663",
        retry: "#f88dbd",
        archived: "#d4a7e9",
        completed: "#82cf76",
      },
      metrics: ["#84abff", "#8ad9ff", "#81c784", "#d4a7e9", "#f88dbd", "#ffa95e"],
    },
    syntaxPalette: "dark",
  },
  dracula: {
    label: "Dracula",
    palette: {
      type: "dark",
      primary: { main: "#bd93f9", dark: "#a981e7", contrastText: "#21222c" },
      secondary: { main: "#8be9fd", contrastText: "#21222c" },
      background: { default: "#21222c", paper: "#282a36" },
      text: { primary: "#f8f8f2", secondary: "#c7cad9" },
      divider: "#777b96",
      action: {
        hover: "rgba(189, 147, 249, 0.12)",
        selected: "rgba(189, 147, 249, 0.18)",
      },
      success: { main: "#50fa7b" },
      error: { main: "#ff6e6e" },
      warning: { main: "#ffb86c" },
      info: { main: "#8be9fd" },
    },
    chartColors: {
      queueSize: {
        active: "#bd93f9",
        pending: "#8be9fd",
        aggregating: "#ffb86c",
        scheduled: "#f1fa8c",
        retry: "#ff79c6",
        archived: "#ff6e6e",
        completed: "#50fa7b",
      },
      metrics: ["#bd93f9", "#8be9fd", "#50fa7b", "#ff79c6", "#ffb86c", "#f1fa8c"],
    },
    syntaxPalette: "dracula",
  },
} as const;

const definitions: Record<keyof typeof themeDefinitions, ThemeDefinition> =
  themeDefinitions;

export type ThemePreference = typeof systemTheme | keyof typeof themeDefinitions;

export const themeOptions = [
  { value: systemTheme, label: "System Default" },
  ...Object.entries(definitions).map(([value, { label }]) => ({ value, label })),
];

export function normalizeThemePreference(value: unknown): ThemePreference {
  // Earlier versions persisted the Dark Theme setting as a numeric enum.
  if (value === 1) {
    return "dark";
  }
  if (value === 2) {
    return "light";
  }
  if (typeof value === "string" && Object.prototype.hasOwnProperty.call(definitions, value)) {
    return value as keyof typeof definitions;
  }
  return systemTheme;
}

export function useTheme(themePreference: ThemePreference): Theme {
  const prefersDarkMode = useMediaQuery("(prefers-color-scheme: dark)", { noSsr: true });
  const preference = normalizeThemePreference(themePreference);
  const themeName = preference === systemTheme
    ? (prefersDarkMode ? "dark" : "light")
    : preference;
  return useMemo(() => {
    const { palette, chartColors, syntaxPalette } = definitions[themeName];
    return createTheme({
      palette,
      chartColors,
      syntaxPalette,
      overrides: {
        MuiCssBaseline: {
          "@global": {
            html: { colorScheme: palette.type },
          },
        },
        MuiOutlinedInput: {
          notchedOutline: {
            borderColor: palette.divider ?? (palette.type === "dark" ? "#8a8a8a" : "#888888"),
          },
        },
        MuiButtonBase: {
          root: {
            "&.Mui-focusVisible": {
              outline: `2px solid ${palette.primary.main}`,
              outlineOffset: -2,
            },
          },
        },
      },
    });
  }, [themeName]);
}

export function isDarkTheme(theme: Theme): boolean {
  return theme.palette.type === "dark";
}
