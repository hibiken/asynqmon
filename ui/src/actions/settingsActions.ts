import type { ThemeFamily, ThemeMode } from "../theme";
import { DailyStatsKey } from "../views/DashboardView";
// List of settings related action types.
export const POLL_INTERVAL_CHANGE = "POLL_INTERVAL_CHANGE";
export const THEME_MODE_CHANGE = "THEME_MODE_CHANGE";
export const THEME_FAMILY_CHANGE = "THEME_FAMILY_CHANGE";
export const TOGGLE_DRAWER = "TOGGLE_DRAWER";
export const TASK_ROWS_PER_PAGE_CHANGE = "TASK_ROWS_PER_PAGE_CHANGE";
export const DAILY_STATS_KEY_CHANGE = "DAILY_STATS_KEY_CHANGE";

interface PollIntervalChangeAction {
  type: typeof POLL_INTERVAL_CHANGE;
  value: number; // new poll interval value in seconds
}

interface ThemeModeChangeAction {
  type: typeof THEME_MODE_CHANGE;
  value: ThemeMode;
}

interface ThemeFamilyChangeAction {
  type: typeof THEME_FAMILY_CHANGE;
  value: ThemeFamily;
}

interface ToggleDrawerAction {
  type: typeof TOGGLE_DRAWER;
}

interface TaskRowsPerPageChange {
  type: typeof TASK_ROWS_PER_PAGE_CHANGE;
  value: number;
}

interface DailyStatsKeyChange {
  type: typeof DAILY_STATS_KEY_CHANGE;
  value: DailyStatsKey;
}

// Union of all settings related action types.
export type SettingsActionTypes =
  | PollIntervalChangeAction
  | ThemeModeChangeAction
  | ThemeFamilyChangeAction
  | ToggleDrawerAction
  | TaskRowsPerPageChange
  | DailyStatsKeyChange;

export function pollIntervalChange(value: number) {
  return {
    type: POLL_INTERVAL_CHANGE,
    value,
  };
}

export function selectThemeMode(value: ThemeMode) {
  return {
    type: THEME_MODE_CHANGE,
    value,
  };
}

export function selectThemeFamily(value: ThemeFamily) {
  return {
    type: THEME_FAMILY_CHANGE,
    value,
  };
}

export function toggleDrawer() {
  return { type: TOGGLE_DRAWER };
}

export function taskRowsPerPageChange(value: number) {
  return {
    type: TASK_ROWS_PER_PAGE_CHANGE,
    value,
  };
}

export function dailyStatsKeyChange(value: DailyStatsKey) {
  return {
    type: DAILY_STATS_KEY_CHANGE,
    value,
  }
}
