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

test("switches the application theme from Settings and persists the preference", async () => {
  render(
    <Provider store={store}>
      <App />
    </Provider>
  );
  await screen.findByText("default (localhost:6379)");

  const selector = screen.getByRole("combobox", { name: "Theme" });
  expect(selector).toHaveValue("system");
  expect(document.body).toHaveStyle({ backgroundColor: "rgb(245, 247, 249)" });

  userEvent.selectOptions(selector, "dracula");
  await waitFor(() => {
    expect(document.body).toHaveStyle({ backgroundColor: "rgb(33, 34, 44)" });
  });
  expect(screen.getByRole("link", { name: "Settings" })).toHaveAttribute(
    "aria-current",
    "page"
  );

  saveState(store.getState());
  expect(loadState().settings?.themePreference).toBe("dracula");

  userEvent.selectOptions(selector, "system");
  expect(selector).toHaveValue("system");
  expect(document.body).toHaveStyle({ backgroundColor: "rgb(245, 247, 249)" });
});

test.each([
  [0, "system"],
  [1, "dark"],
  [2, "light"],
  ["dracula", "dracula"],
  ["unknown", "system"],
  ["constructor", "system"],
  [null, "system"],
  [undefined, "system"],
])("loads saved theme %p as %s", (storedTheme, expectedTheme) => {
  localStorage.setItem("asynqmon:state", JSON.stringify({
    settings: { themePreference: storedTheme, pollInterval: 12 },
  }));

  expect(loadState().settings).toMatchObject({
    themePreference: expectedTheme,
    pollInterval: 12,
  });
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
