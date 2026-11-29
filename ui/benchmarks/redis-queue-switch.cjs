const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const puppeteer = require(process.env.PUPPETEER_MODULE || "puppeteer-core");

const [baseDir, patchDir, chrome, sampleCount = "8"] = process.argv.slice(2);
assert(baseDir && patchDir && chrome, "Usage: node redis-queue-switch.cjs BASE_BUILD PATCH_BUILD CHROME [SAMPLES]");
const count = Number(sampleCount);
assert(Number.isInteger(count) && count > 0);

const environments = ["a", "b", "c"];
const connections = environments.map((environment, index) => ({
  environment, name: "jobs", addr: `synthetic-redis-${index + 1}:6379`,
}));
const home = "/environments/~a/services/~jobs/";
const buildDirs = { base: baseDir, patch: patchDir };
const now = () => performance.timeOrigin + performance.now();

function queue(env, index, revision) {
  return {
    queue: `${env}-q${String(index).padStart(2, "0")}-r${revision}`,
    paused: false, size: 1, groups: 0, latency_msec: 0, display_latency: "0s",
    memory_usage_bytes: 1024, active: 0, pending: 1, aggregating: 0,
    scheduled: 0, retry: 0, archived: 0, completed: 0, processed: 10,
    failed: 0, timestamp: "2026-01-01T00:00:00Z",
  };
}

function mockServer(run) {
  return http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    const json = (data) => res.writeHead(200, {
      "Content-Type": "application/json", "Cache-Control": "no-store",
    }).end(JSON.stringify(data));

    if (url.pathname === "/api/connections") {
      run.discovery++;
      return json({ connections, default_selection: connections[0] });
    }

    if (url.pathname === "/api/queues" || url.pathname === "/api/queue_stats") {
      const scope = req.headers["x-asynqmon-redis-selection"];
      const legacy = req.headers["x-asynqmon-connection-encoded"];
      const env = connections.find((conn) => scope === `${conn.environment}/${conn.name}`)?.environment;
      if (!env || legacy) {
        run.invalidHeaders.push({ scope, legacy });
        return res.writeHead(400).end("Expected exactly one grouped Redis selection header");
      }
      if (url.pathname.endsWith("/queue_stats")) {
        run.stats[env]++;
        return json({ stats: {} });
      }
      const revision = run.requests.filter((r) => r.env === env).length + 1;
      const request = { env, revision, started: now(), ended: null };
      run.requests.push(request);
      if (env === "b" && run.latency) {
        await delay(run.latency);
      }
      const queues = Array.from({ length: 25 }, (_, index) => queue(env, index, revision));
      res.setHeader("X-Benchmark-Revision", String(revision));
      request.ended = now();
      return json({ queues });
    }

    if (url.pathname.startsWith("/api/")) {
      return res.writeHead(404).end();
    }

    try {
      const dir = buildDirs[run.variant];
      const name = path.extname(url.pathname) ? url.pathname.slice(1) : "index.html";
      if (name === "index.html") {
        const html = (await fs.readFile(path.join(dir, name), "utf8"))
          .replace(/<link[^>]+href="https:\/\/fonts\.googleapis\.com[^"]*"[^>]*>/g, "")
          .replace(/\/\[\[\.RootPath\]\]/g, "")
          .replace(/\/\[\[\.PrometheusAddr\]\]/g, "")
          .replace(/\/\[\[\.ReadOnly\]\]/g, "false");
        run.documents++;
        return res.writeHead(200, { "Content-Type": "text/html" }).end(html);
      }
      const file = await fs.readFile(path.join(dir, name));
      const contentType = name.endsWith(".js") ? "application/javascript" : "application/octet-stream";
      res.writeHead(200, { "Content-Type": contentType }).end(file);
    } catch {
      res.writeHead(404).end();
    }
  });
}

function observeRows() {
  const key = "redis-queue-switch-benchmark";
  const stamp = () => performance.timeOrigin + performance.now();
  const read = () => JSON.parse(sessionStorage.getItem(key));
  new MutationObserver(() => {
    const measurement = read();
    if (!measurement || measurement.fresh) return;
    const first = document.querySelector('table[aria-label="queues overview table"] tbody tr th a');
    const marker = first?.textContent.match(/^([abc])-q00-r(\d+)$/);
    if (!marker || marker[1] !== measurement.env) return;
    const revision = Number(marker[2]);
    const at = stamp();
    const refreshing = document.querySelector("main [role=status]")?.textContent.includes("Refreshing") || false;
    if (!measurement.first) measurement.first = { at, revision, refreshing };
    if (revision >= measurement.expected && !refreshing) measurement.fresh = { at, revision };
    sessionStorage.setItem(key, JSON.stringify(measurement));
  }).observe(document, { childList: true, subtree: true, characterData: true });

  window.startBenchmarkClick = (env, expected) => {
    const selector = document.querySelector('nav[aria-label="Redis environments"]');
    const link = Array.from(selector.querySelectorAll("a")).find((a) => a.textContent === env);
    link.addEventListener("click", () => {
      sessionStorage.setItem(key, JSON.stringify({ env, expected, clicked: stamp() }));
    }, { capture: true, once: true });
    link.click();
  };
}

async function click(page, env, revision) {
  await page.evaluate((target, expected) => window.startBenchmarkClick(target, expected), env, revision);
  const result = await page.waitForFunction(() => {
    const observation = JSON.parse(sessionStorage.getItem("redis-queue-switch-benchmark"));
    return observation?.fresh ? observation : null;
  });
  return result.jsonValue();
}

async function sample(browser, run, url, scenario) {
  const context = await browser.createBrowserContext();
  try {
    const page = await context.newPage();
    await page.setViewport({ width: 1280, height: 900 });
    await page.evaluateOnNewDocument(observeRows);
    const network = [];
    const cdp = await page.createCDPSession();
    const pending = new Map();
    await cdp.send("Network.enable");
    cdp.on("Network.requestWillBeSent", ({ request, requestId, timestamp }) => {
      if (!request.url.endsWith("/api/queues")) return;
      const scope = Object.entries(request.headers).find(([name]) =>
        name.toLowerCase() === "x-asynqmon-redis-selection")?.[1];
      pending.set(requestId, { env: scope?.split("/")[0], timestamp });
    });
    cdp.on("Network.responseReceived", ({ requestId, response }) => {
      const request = pending.get(requestId);
      if (!request) return;
      request.revision = Number(Object.entries(response.headers).find(([name]) =>
        name.toLowerCase() === "x-benchmark-revision")?.[1]);
    });
    cdp.on("Network.loadingFinished", ({ requestId, timestamp }) => {
      const request = pending.get(requestId);
      if (!request) return;
      network.push({ env: request.env, revision: request.revision, apiMs: (timestamp - request.timestamp) * 1000 });
      pending.delete(requestId);
    });

    await page.goto(url + home);
    await page.waitForSelector('table[aria-label="queues overview table"] a[href$="a-q00-r1"]');
    const cold = await click(page, "b", 1);
    await delay(125);
    await click(page, "a", run.variant === "base" ? 2 : 3);
    if (scenario === "completed") await delay(run.latency + 125);
    const expected = run.variant === "patch" && scenario === "completed" ? 3 : 2;
    const returned = await click(page, "b", expected);
    await delay(125);

    assert.deepEqual(run.invalidHeaders, []);
    assert.equal(run.requests.filter((r) => r.env === "c").length, 0);
    assert.equal(run.discovery, run.variant === "base" ? 4 : 1);
    assert.equal(run.documents, run.variant === "base" ? 4 : 1);
    assert.equal(run.requests.filter((r) => r.env === "a").length, run.variant === "base" ? 2 : 4);
    assert.equal(run.requests.filter((r) => r.env === "b").length, expected);

    const b2 = run.requests.find((r) => r.env === "b" && r.revision === 2);
    const prefetch = b2.started >= returned.clicked ? "none" :
      b2.ended < returned.clicked ? "completed" : "in-flight";
    assert.equal(prefetch, run.variant === "patch" ? scenario : "none");
    assert.equal(returned.first.revision, run.variant === "base" ? returned.fresh.revision : expected - 1);
    assert.equal(returned.first.refreshing, run.variant === "patch");
    const freshRequest = run.requests.find((r) => r.env === "b" && r.revision === expected);
    if (run.variant === "patch" && run.latency) assert(returned.first.at < freshRequest.ended);

    return { cold, returned, prefetch, network, ...run };
  } finally {
    await context.close();
  }
}

async function main() {
  const run = {};
  const server = mockServer(run);
  await new Promise((resolve, reject) => server.listen(0, "127.0.0.1", resolve).on("error", reject));
  let browser;
  try {
    browser = await puppeteer.launch({ executablePath: chrome, headless: "shell" });
    const url = `http://127.0.0.1:${server.address().port}`;
    const browserVersion = await browser.version();
    const samples = [];

    for (const [latency, scenario] of [[0, "completed"], [400, "completed"], [400, "in-flight"]]) {
      for (let index = -1; index < count; index++) {
        for (const variant of index % 2 ? ["patch", "base"] : ["base", "patch"]) {
          Object.assign(run, { variant, latency, discovery: 0, documents: 0, stats: { a: 0, b: 0, c: 0 }, requests: [], invalidHeaders: [] });
          process.stderr.write(`${latency}ms ${scenario} ${variant} ${index < 0 ? "warmup" : index + 1}\n`);
          const result = await sample(browser, run, url, scenario);
          if (index >= 0) samples.push({ ...result, scenario });
        }
      }
    }
    console.log(JSON.stringify({ browserVersion, samples }, null, 2));
  } finally {
    await browser?.close();
    server.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
