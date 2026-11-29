import React from "react";
import { render, screen, within } from "@testing-library/react";
import { Provider } from "react-redux";
import App from "./App";
import {
  listServers,
  ListConnectionsResponse,
  listConnections,
  setSelectedConnection,
} from "./api";
import store from "./store";

jest.mock("./components/SyntaxHighlighter", () => () => null);

jest.mock("./api", () => ({
  ...jest.requireActual("./api"),
  listServers: jest.fn(),
  listConnections: jest.fn(),
  setSelectedConnection: jest.fn(),
}));

test("loads a scoped Redis page only after selecting its environment", async () => {
  window.ROOT_PATH = "/monitor";
  window.history.replaceState({}, "", "/monitor/environments/~Prod/servers");

  let finishDiscovery!: (response: ListConnectionsResponse) => void;
  const discovery = new Promise<ListConnectionsResponse>((resolve) => {
    finishDiscovery = resolve;
  });
  (listConnections as jest.MockedFunction<typeof listConnections>).mockReturnValue(
    discovery
  );
  (listServers as jest.MockedFunction<typeof listServers>).mockImplementation(
    async () => {
      expect(setSelectedConnection).toHaveBeenCalledWith(expect.objectContaining({ name: "Prod" }));
      return { servers: [] };
    }
  );

  render(
    <Provider store={store}>
      <App />
    </Provider>
  );

  expect(screen.getByRole("status")).toHaveTextContent("Loading Redis");
  expect(listServers).not.toHaveBeenCalled();

  finishDiscovery({
    connections: [
      { name: "Dev", addr: "127.0.0.1:16379" },
      { name: "Prod", addr: "127.0.0.1:16380" },
    ],
    default: "Dev",
  });

  await screen.findByRole("heading", { name: "Servers" });
  const environments = within(
    screen.getByRole("navigation", { name: "Redis environments" })
  );
  expect(environments.getByRole("link", { name: "Prod" })).toHaveAttribute(
    "aria-current",
    "true"
  );
  expect(environments.getByRole("link", { name: "Dev" })).toHaveAttribute(
    "href",
    "/monitor/environments/~Dev/"
  );
  expect(screen.getByRole("button", { name: "Queues" })).toHaveAttribute(
    "href",
    "/monitor/environments/~Prod/"
  );
});
