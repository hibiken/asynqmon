import React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Provider } from "react-redux";
import App from "./App";
import { listQueuesAsync } from "./actions/queuesActions";
import { listConnections, listQueues, ListQueuesResponse, listQueueStats, pauseQueue, Queue } from "./api";
import store from "./store";

jest.mock("./components/SyntaxHighlighter", () => () => null);
jest.mock("./components/QueueSizeChart", () => () => null);
jest.mock("./components/DailyStatsChart", () => () => null);
jest.mock("./api", () => ({
  ...jest.requireActual("./api"),
  listConnections: jest.fn(),
  listQueues: jest.fn(),
  listQueueStats: jest.fn(),
  pauseQueue: jest.fn(),
}));

function queue(name: string): Queue {
  return {
    queue: name, paused: false, size: 1, groups: 0, latency_msec: 0,
    display_latency: "0s", memory_usage_bytes: 0, active: 0, pending: 1,
    aggregating: 0, scheduled: 0, retry: 0, archived: 0, completed: 0,
    processed: 0, failed: 0, timestamp: "",
  };
}

test("refreshes only the active Redis selection and isolates cached rows and actions", async () => {
  window.ROOT_PATH = "/monitor";
  window.READ_ONLY = false;
  window.history.replaceState({}, "", "/monitor/environments/~dev/services/~jobs/");
  const devJobs = { environment: "dev", name: "jobs", addr: "redis-a:6379" };
  const prodJobs = { environment: "prod", name: "jobs", addr: "redis-b:6379" };
  const devOther = { environment: "dev", name: "other", addr: "redis-a:6379" };
  const connections = [devJobs, prodJobs, devOther];
  (listConnections as jest.Mock).mockResolvedValue({ connections, default_selection: prodJobs });
  (listQueueStats as jest.Mock).mockResolvedValue({ stats: {} });

  const requests: Array<{
    connection: typeof devJobs;
    resolve: (value: ListQueuesResponse) => void;
    reject: (error: Error) => void;
  }> = [];
  (listQueues as jest.Mock).mockImplementation((connection) =>
    new Promise<ListQueuesResponse>((resolve, reject) => {
      requests.push({ connection, resolve, reject });
    })
  );
  const finish = async (index: number, name: string, snapshot?: ListQueuesResponse["snapshot"]) => {
    await act(async () => requests[index].resolve({ queues: [queue(name)], snapshot }));
  };
  const pollQueues = () => act(() => { void store.dispatch(listQueuesAsync()); });
  const switchTo = (kind: string, name: string) =>
    fireEvent.click(within(screen.getByRole("navigation", { name: kind })).getByRole("link", { name }));
  const env = (name: string) => switchTo("Redis environments", name);
  const service = (name: string) => {
    fireEvent.focus(screen.getByLabelText("Service", { selector: "input" }));
    fireEvent.click(within(screen.getByRole("listbox")).getByRole("option", { name }));
  };
  const row = (name: string) => screen.queryByRole("link", { name });

  render(<Provider store={store}><App /></Provider>);
  const log = jest.spyOn(console, "error").mockImplementation(() => {});
  try {
    await waitFor(() => expect(requests.map(r => r.connection)).toEqual([devJobs]));
    expect(screen.getByRole("status")).toHaveTextContent("Loading queues");
    await finish(0, "dev-cached");
    expect(row("dev-cached")).toBeInTheDocument();
    expect(requests).toHaveLength(1);

    env("prod");
    expect(window.location.pathname).toBe("/monitor/environments/~prod/services/~jobs/");
    expect(row("dev-cached")).toBeNull();
    expect(requests.map((request) => request.connection)).toEqual([devJobs, prodJobs]);
    await finish(1, "prod-cached");
    expect(row("prod-cached")).toBeInTheDocument();
    expect(requests).toHaveLength(2);

    env("dev");
    // A resposta da requisição 2 continua pendente quando a linha aparece.
    expect(row("dev-cached")).toHaveAttribute("href", "/monitor/environments/~dev/services/~jobs/queues/dev-cached");
    expect(screen.getByRole("status")).toHaveTextContent("Refreshing queues");
    expect(requests[2].connection).toEqual(devJobs);

    service("other");
    expect(row("dev-cached")).toBeNull();
    expect(requests[3].connection).toEqual(devOther);

    act(() => window.history.back());
    await waitFor(() => expect(window.location.pathname).toBe("/monitor/environments/~dev/services/~jobs/"));
    expect(row("dev-cached")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Refreshing queues");
    expect(requests).toHaveLength(4);
    await finish(3, "obsolete-other");
    expect(row("obsolete-other")).toBeNull();
    expect(row("dev-cached")).toBeInTheDocument();
    await finish(2, "dev-fresh");
    expect(row("dev-fresh")).toBeInTheDocument();
    expect(requests).toHaveLength(4);

    act(() => window.history.forward());
    await waitFor(() => expect(window.location.pathname).toBe("/monitor/environments/~dev/services/~other/"));
    expect(row("dev-fresh")).toBeNull();
    expect(row("obsolete-other")).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("Loading queues");
    expect(requests[4].connection).toEqual(devOther);
    await finish(4, "other-fresh");
    expect(row("other-fresh")).toBeInTheDocument();
    expect(requests).toHaveLength(5);

    service("jobs");
    expect(row("dev-fresh")).toBeInTheDocument();
    expect(requests[5].connection).toEqual(devJobs);
    await act(async () => requests[5].reject(new Error("unavailable")));
    expect(screen.getByRole("alert")).toHaveTextContent("Showing the last loaded queues");
    expect(row("dev-fresh")).toBeInTheDocument();

    let finishPause!: () => void;
    (pauseQueue as jest.Mock).mockReturnValue(new Promise<void>((resolve) => {
      finishPause = resolve;
    }));
    const cachedRow = row("dev-fresh")!.closest("tr")!;
    fireEvent.mouseEnter(cachedRow.querySelector("td:last-child")!);
    fireEvent.click(within(cachedRow).getByRole("button", { name: "Pause" }));
    expect(pauseQueue).toHaveBeenCalledWith("dev-fresh");

    env("prod");
    expect(row("prod-cached")).toBeInTheDocument();
    expect(requests[6].connection).toEqual(prodJobs);
    const expired = { updated_at: "2026-01-01T01:02:03Z", stale: true, refreshing: true };
    await finish(6, "dev-fresh", expired);
    expect(screen.getByRole("status")).toHaveTextContent("Refreshing queues");
    expect(screen.getByText("Last updated:").querySelector("time")).toHaveAttribute("datetime", expired.updated_at);
    await act(async () => finishPause());
    const sameNamedProdRow = row("dev-fresh")!.closest("tr")!;
    expect(within(sameNamedProdRow).getByText("run")).toBeInTheDocument();
    expect(requests).toHaveLength(7);

    pollQueues();
    await finish(7, "dev-fresh", { ...expired, refreshing: false, refresh_failed: true });
    expect(screen.getByRole("alert")).toHaveTextContent("Showing the last loaded queues");
    expect(row("dev-fresh")).toBeInTheDocument();
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByText("Last updated:").querySelector("time")).toHaveAttribute("datetime", expired.updated_at);

    pollQueues();
    const refreshed = { updated_at: "2026-01-01T01:03:10Z", stale: false, refreshing: false };
    await finish(8, "prod-refreshed", refreshed);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    expect(row("prod-refreshed")).toBeInTheDocument();
    expect(screen.getByText("Last updated:").querySelector("time")).toHaveAttribute("datetime", refreshed.updated_at);
    expect(listConnections).toHaveBeenCalledTimes(1);
  } finally {
    log.mockRestore();
  }
}, 45000);
