import {
  connectionHome,
  connectionFromPath,
  paths,
  queueDetailsPath,
  scopeCurrentLocation,
  taskDetailsPath,
} from "./paths";

beforeEach(() => {
  window.ROOT_PATH = "/monitor";
  window.history.replaceState({}, "", "/monitor/");
});

test.each([
  "Dev",
  " Equipe São Paulo ",
  "負荷 🚀/../%,=+?#!'()*",
  "/",
  "%2F",
  ".",
  "..",
  "+",
  " ",
])("round-trips the exact environment name %j through internal links", (name) => {
  const home = connectionHome({ name });
  const segment = home.split("/")[3];
  expect(segment).toMatch(/^~[A-Za-z0-9._~+=-]+$/);

  window.history.pushState({}, "", home);
  expect(connectionFromPath()).toEqual({ name });

  const details = queueDetailsPath("jobs", "pending");
  expect(details).toBe(home + "queues/jobs?status=pending");
  window.history.pushState({}, "", details);
  expect(connectionFromPath()).toEqual({ name });
  expect(taskDetailsPath("jobs", "id")).toBe(home + "queues/jobs/tasks/id");
  expect(paths().REDIS).toBe(home + "redis");
});

test("reads old links and normalizes subsequent navigation", () => {
  const name = " Equipe São Paulo ";
  window.history.pushState({}, "", `/monitor/environments/~${encodeURIComponent(name)}/`);
  expect(connectionFromPath()).toEqual({ name });
  expect(paths().REDIS).toBe(connectionHome({ name }) + "redis");
  expect(connectionHome({ name: "Prod" })).toBe("/monitor/environments/~Prod/");
});

test("distinguishes an invalid environment URL from an unscoped URL", () => {
  expect(connectionFromPath()).toBeUndefined();
  window.history.pushState({}, "", "/monitor/environments/~+=ZZ/");
  expect(connectionFromPath()).toBeNull();
  expect(paths().HOME).toBe("/monitor/environments/~/");
});

test("keeps an exact pair in queue links, task links and route patterns", () => {
  const selection = { environment: " Pré / dev ", name: "共通 🚀/../%,=" };
  const home = connectionHome(selection);
  window.history.replaceState({}, "", home + "queues/jobs?status=pending");
  expect(connectionFromPath()).toEqual(selection);
  expect(paths(true).QUEUE_DETAILS).toBe(
    "/monitor/environments/:environment/services/:service/queues/:qname"
  );
  expect(queueDetailsPath("other", "pending")).toBe(
    home + "queues/other?status=pending"
  );
  expect(taskDetailsPath("jobs", "42")).toBe(home + "queues/jobs/tasks/42");
});

test.each([
  "/monitor/environments",
  "/monitor/environments/~dev/services",
  "/monitor/environments/~dev/services/~/",
  "/monitor/environments/~dev/services/no-marker/redis",
  "/monitor/environments/no-marker/services/~service/redis",
])("rejects malformed explicit scope %s", (path) => {
  window.history.replaceState({}, "", path);
  expect(connectionFromPath()).toBeNull();
});

test("scopes the default pair without losing a deep link or its query and hash", () => {
  window.history.replaceState({}, "", "/monitor/queues/jobs?status=pending#task");
  expect(scopeCurrentLocation({ environment: "dev", name: "shared" })).toBe(
    "/monitor/environments/~dev/services/~shared/queues/jobs?status=pending#task"
  );
});
