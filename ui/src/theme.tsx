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
    syntaxPalette: "light" | "dark" | "dracula" | "alucard";
  }

  interface ThemeOptions {
    chartColors?: Theme["chartColors"];
    syntaxPalette?: Theme["syntaxPalette"];
  }
}

interface ThemeDefinition {
  palette: PaletteOptions & {
    type: "light" | "dark";
    primary: { main: string };
  };
  chartColors: ChartColors;
  syntaxPalette: Theme["syntaxPalette"];
}

// Alucard Classic: https://draculatheme.com/spec
export const alucardColors = {
  background: "#fffbeb",
  foreground: "#1f1f1f",
  muted: "#6c664b",
  purple: "#644ac9",
  cyan: "#036a96",
  green: "#14710a",
  orange: "#a34d14",
  red: "#cb3a2a",
  yellow: "#846e15",
  pink: "#a3144d",
};

const themeDefinitions = {
  light: {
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
  alucard: {
    palette: {
      type: "light",
      primary: { main: alucardColors.purple, contrastText: alucardColors.background },
      secondary: { main: alucardColors.cyan, contrastText: alucardColors.background },
      background: { default: "#efeddc", paper: alucardColors.background },
      text: { primary: alucardColors.foreground, secondary: alucardColors.muted },
      divider: "#938b71",
      action: {
        hover: "rgba(100, 74, 201, 0.08)",
        selected: "rgba(100, 74, 201, 0.12)",
      },
      success: { main: alucardColors.green },
      error: { main: alucardColors.red },
      warning: { main: alucardColors.orange },
      info: { main: alucardColors.cyan },
    },
    chartColors: {
      queueSize: {
        active: alucardColors.purple,
        pending: alucardColors.cyan,
        aggregating: alucardColors.orange,
        scheduled: alucardColors.yellow,
        retry: alucardColors.pink,
        archived: alucardColors.red,
        completed: alucardColors.green,
      },
      metrics: [
        alucardColors.purple, alucardColors.cyan, alucardColors.green,
        alucardColors.pink, alucardColors.orange, alucardColors.yellow,
      ],
    },
    syntaxPalette: "alucard",
  },
} as const;

const definitions: Record<keyof typeof themeDefinitions, ThemeDefinition> =
  themeDefinitions;

export const modeOptions = [
  { value: "system", label: "System Default" },
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
] as const;

export type ThemeMode = typeof modeOptions[number]["value"];

const themeFamilies = {
  asynqmon: { label: "Asynqmon", light: "light", dark: "dark" },
  dracula: { label: "Dracula", light: "alucard", dark: "dracula" },
} as const;

export type ThemeFamily = keyof typeof themeFamilies;

export const themeOptions = Object.entries(themeFamilies)
  .map(([value, { label }]) => ({ value, label }));

export function normalizeThemeMode(value: unknown): ThemeMode {
  return value === "light" || value === "dark" ? value : "system";
}

export function normalizeThemeFamily(value: unknown): ThemeFamily {
  if (typeof value === "string" && Object.prototype.hasOwnProperty.call(themeFamilies, value)) {
    return value as ThemeFamily;
  }
  return "asynqmon";
}

export function useTheme(mode: ThemeMode, family: ThemeFamily): Theme {
  const prefersDarkMode = useMediaQuery("(prefers-color-scheme: dark)", { noSsr: true });
  const resolvedMode = mode === "system"
    ? (prefersDarkMode ? "dark" : "light")
    : mode;
  const themeName = themeFamilies[family][resolvedMode];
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
