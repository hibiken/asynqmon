import React from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Provider } from "react-redux";
import { listConnections } from "./api";
import App from "./App";
import { loadState, saveState } from "./localStorage";
import store from "./store";

jest.mock("./api", () => ({
  ...jest.requireActual("./api"),
  listConnections: jest.fn(),
}));

jest.mock("./components/SyntaxHighlighter", () => () => null);

beforeEach(() => {
  localStorage.clear();
  window.ROOT_PATH = "";
  window.history.replaceState({}, "", "/settings");
  (listConnections as jest.Mock).mockResolvedValue({
    connections: [{ name: "default", addr: "localhost:6379" }],
    default: "default",
  });
});

test("switches mode and theme independently and persists both", async () => {
  render(
    <Provider store={store}>
      <App />
    </Provider>
  );
  await screen.findByText("default (localhost:6379)");

  const mode = screen.getByRole("combobox", { name: "Mode" });
  const theme = screen.getByRole("combobox", { name: "Theme" });
  expect(mode).toHaveValue("system");
  expect(theme).toHaveValue("asynqmon");
  expect(document.body).toHaveStyle({ backgroundColor: "rgb(245, 247, 249)" });

  userEvent.selectOptions(theme, "dracula");
  await waitFor(() => {
    expect(document.body).toHaveStyle({ backgroundColor: "rgb(239, 237, 220)" });
  });
  expect(mode).toHaveValue("system");

  userEvent.selectOptions(mode, "dark");
  expect(theme).toHaveValue("dracula");
  expect(document.body).toHaveStyle({ backgroundColor: "rgb(33, 34, 44)" });
  expect(screen.getByRole("link", { name: "Settings" })).toHaveAttribute(
    "aria-current",
    "page"
  );

  saveState(store.getState());
  expect(loadState().settings).toMatchObject({
    themeMode: "dark",
    themeFamily: "dracula",
  });

  userEvent.selectOptions(theme, "asynqmon");
  expect(mode).toHaveValue("dark");
  expect(document.body).toHaveStyle({ backgroundColor: "rgb(48, 48, 48)" });

  userEvent.selectOptions(mode, "system");
  expect(document.body).toHaveStyle({ backgroundColor: "rgb(245, 247, 249)" });
});

test.each([
  [0, "system", "asynqmon"],
  [1, "dark", "asynqmon"],
  [2, "light", "asynqmon"],
  ["system", "system", "asynqmon"],
  ["light", "light", "asynqmon"],
  ["dark", "dark", "asynqmon"],
  ["dracula", "dark", "dracula"],
  ["unknown", "system", "asynqmon"],
  [null, "system", "asynqmon"],
  [undefined, "system", "asynqmon"],
])("migrates the saved theme %p to %s mode and %s theme", (previous, mode, family) => {
  localStorage.setItem("asynqmon:state", JSON.stringify({
    settings: { themePreference: previous, pollInterval: 12 },
  }));

  const settings = loadState().settings;
  expect(settings).toMatchObject({
    themeMode: mode,
    themeFamily: family,
    pollInterval: 12,
  });
  expect(settings).not.toHaveProperty("themePreference");
});

test.each([
  [{ themeMode: "sepia", themeFamily: "dracula" }, "system", "dracula"],
  [{ themeMode: "light", themeFamily: "constructor" }, "light", "asynqmon"],
  [{ themeMode: "system", themeFamily: "dracula", themePreference: "dark" }, "system", "dracula"],
])("normalizes saved appearance %p to %s mode and %s theme", (stored, mode, family) => {
  localStorage.setItem("asynqmon:state", JSON.stringify({ settings: stored }));

  expect(loadState().settings).toMatchObject({ themeMode: mode, themeFamily: family });
});

test("can start with default settings when local storage is blocked", () => {
  const storage = jest.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error("Storage is unavailable");
  });
  const log = jest.spyOn(console, "log").mockImplementation(() => {});
  try {
    expect(loadState()).toEqual({});
  } finally {
    storage.mockRestore();
    log.mockRestore();
  }
});
