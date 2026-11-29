import React from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Provider } from "react-redux";
import App from "./App";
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

test("shows scoped cached rows during refresh and prefetches only the last selection", async () => {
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
  const finish = async (index: number, name: string) => {
    await act(async () => requests[index].resolve({ queues: [queue(name)] }));
  };
  const switchTo = (kind: string, name: string) =>
    fireEvent.click(within(screen.getByRole("navigation", { name: kind })).getByRole("link", { name }));
  const env = (name: string) => switchTo("Redis environments", name);
  const service = (name: string) => switchTo("Redis services", name);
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
    expect(requests.map(r => r.connection)).toEqual([devJobs, prodJobs]);
    await finish(1, "prod-cached");
    expect(row("prod-cached")).toBeInTheDocument();
    expect(requests.map(r => r.connection)).toEqual([devJobs, prodJobs, devJobs]);

    env("dev");
    // A resposta da requisição 2 continua pendente quando a linha aparece.
    expect(row("dev-cached")).toHaveAttribute("href", "/monitor/environments/~dev/services/~jobs/queues/dev-cached");
    expect(screen.getByRole("status")).toHaveTextContent("Refreshing queues");
    expect(requests).toHaveLength(3);
    await finish(2, "dev-fresh");
    expect(row("dev-fresh")).toBeInTheDocument();
    expect(requests.map(r => r.connection)).toEqual([devJobs, prodJobs, devJobs, prodJobs]);

    service("other");
    expect(row("dev-fresh")).toBeNull();
    expect(requests[4].connection).toEqual(devOther);
    await finish(4, "other-fresh");
    expect(requests[5].connection).toEqual(devJobs);
    await finish(3, "obsolete-prod");
    expect(row("other-fresh")).toBeInTheDocument();
    expect(row("obsolete-prod")).toBeNull();

    act(() => window.history.back());
    await waitFor(() => expect(window.location.pathname).toBe("/monitor/environments/~dev/services/~jobs/"));
    expect(row("dev-fresh")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Refreshing queues");
    expect(requests).toHaveLength(6);
    await act(async () => requests[5].reject(new Error("unavailable")));
    expect(screen.getByRole("alert")).toHaveTextContent("Showing the last loaded queues");
    expect(row("dev-fresh")).toBeInTheDocument();
    expect(requests).toHaveLength(6);

    act(() => window.history.forward());
    await waitFor(() => expect(window.location.pathname).toBe("/monitor/environments/~dev/services/~other/"));
    expect(row("other-fresh")).toBeInTheDocument();
    expect(row("dev-fresh")).toBeNull();
    expect(requests[6].connection).toEqual(devOther);
    await finish(6, "other-refreshed");
    expect(requests[7].connection).toEqual(devJobs);
    await finish(7, "dev-prefetched");

    service("jobs");
    expect(row("dev-prefetched")).toBeInTheDocument();
    expect(screen.getByRole("status")).toHaveTextContent("Refreshing queues");
    expect(requests[8].connection).toEqual(devJobs);
    let finishPause!: () => void;
    (pauseQueue as jest.Mock).mockReturnValue(new Promise<void>((resolve) => {
      finishPause = resolve;
    }));
    const cachedRow = row("dev-prefetched")!.closest("tr")!;
    fireEvent.mouseEnter(cachedRow.querySelector("td:last-child")!);
    fireEvent.click(within(cachedRow).getByRole("button", { name: "Pause" }));
    expect(pauseQueue).toHaveBeenCalledWith("dev-prefetched");

    env("prod");
    expect(row("prod-cached")).toBeInTheDocument();
    expect(row("obsolete-prod")).toBeNull();
    expect(requests[9].connection).toEqual(prodJobs);
    await finish(8, "obsolete-dev");
    expect(row("obsolete-dev")).toBeNull();
    await finish(9, "dev-prefetched");

    await act(async () => finishPause());
    const sameNamedProdRow = row("dev-prefetched")!.closest("tr")!;
    expect(within(sameNamedProdRow).getByText("run")).toBeInTheDocument();
    expect(requests[10].connection).toEqual(devJobs);
    await finish(10, "dev-prefetched-fresh");
    expect(listConnections).toHaveBeenCalledTimes(1);
  } finally {
    log.mockRestore();
  }
}, 45000);
