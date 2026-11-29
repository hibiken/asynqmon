import {
  environmentHome,
  environmentNameFromPath,
  paths,
  queueDetailsPath,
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
  const home = environmentHome(name);
  const segment = home.split("/")[3];
  expect(segment).toMatch(/^~[A-Za-z0-9._~+=-]+$/);

  window.history.pushState({}, "", home);
  expect(environmentNameFromPath()).toBe(name);

  const details = queueDetailsPath("jobs", "pending");
  expect(details).toBe(home + "queues/jobs?status=pending");
  window.history.pushState({}, "", details);
  expect(environmentNameFromPath()).toBe(name);
  expect(taskDetailsPath("jobs", "id")).toBe(home + "queues/jobs/tasks/id");
  expect(paths().REDIS).toBe(home + "redis");
});

test("reads old links and normalizes subsequent navigation", () => {
  const name = " Equipe São Paulo ";
  window.history.pushState({}, "", `/monitor/environments/~${encodeURIComponent(name)}/`);
  expect(environmentNameFromPath()).toBe(name);
  expect(paths().REDIS).toBe(environmentHome(name) + "redis");
  expect(environmentHome("Prod")).toBe("/monitor/environments/~Prod/");
});

test("distinguishes an invalid environment URL from an unscoped URL", () => {
  expect(environmentNameFromPath()).toBeUndefined();
  window.history.pushState({}, "", "/monitor/environments/~+=ZZ/");
  expect(environmentNameFromPath()).toBeNull();
  expect(paths().HOME).toBe("/monitor/environments/~/");
});
