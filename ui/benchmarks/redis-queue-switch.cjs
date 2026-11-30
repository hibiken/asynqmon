const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const http = require("node:http");
const path = require("node:path");
const { setTimeout: delay } = require("node:timers/promises");
const puppeteer = require(process.env.PUPPETEER_MODULE || "puppeteer-core");

const args = process.argv.slice(2);
const prefetchAB = args[0] === "--prefetch-ab";
const [baseDir, patchDir, chrome, sampleCount = "8"] = prefetchAB ? args.slice(1) : args;
assert(baseDir && patchDir && chrome, "Usage: node redis-queue-switch.cjs [--prefetch-ab] BASE_BUILD PATCH_BUILD CHROME [SAMPLES]");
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
    cdp.on("Network.requestWillBeSent", ({ request, requestId, timestamp, wallTime }) => {
      if (!request.url.endsWith("/api/queues")) return;
      const scope = Object.entries(request.headers).find(([name]) =>
        name.toLowerCase() === "x-asynqmon-redis-selection")?.[1];
      pending.set(requestId, { env: scope?.split("/")[0], timestamp, wallTime });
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
      const apiMs = (timestamp - request.timestamp) * 1000;
      network.push({
        env: request.env,
        revision: request.revision,
        apiMs,
        responseAt: request.wallTime * 1000 + apiMs,
      });
      pending.delete(requestId);
    });

    await page.goto(url + home);
    await page.waitForSelector('table[aria-label="queues overview table"] a[href$="a-q00-r1"]');
    const cold = await click(page, "b", 1);
    await delay(125);
    const prefetchEnabled = run.variant === "patch";
    const returnedToA = await click(page, "a", prefetchEnabled ? 3 : 2);
    if (scenario !== "rapid" && scenario !== "in-flight") await delay(run.latency + 125);

    const expected = prefetchEnabled && scenario === "completed" ? 3 : 2;
    const returned = scenario === "no-return" ? null : await click(page, "b", expected);
    await delay(125);

    assert.deepEqual(run.invalidHeaders, []);
    const queueCount = (env) => run.requests.filter((r) => r.env === env).length;
    assert.equal(queueCount("c"), 0);
    const documents = prefetchAB || prefetchEnabled ? 1 : 4;
    assert.equal(run.discovery, documents);
    assert.equal(run.documents, documents);
    assert.equal(queueCount("a"), prefetchEnabled ? returned ? 4 : 3 : 2);

    const b2 = run.requests.find((r) => r.env === "b" && r.revision === 2);
    if (!returned) {
      assert.equal(queueCount("b"), prefetchEnabled ? 2 : 1);
      if (b2) assert(b2.ended);
      return { cold, returnedToA, returned, prefetch: b2 ? "unused" : "none", network, ...run };
    }

    const prefetch = b2.started >= returned.clicked ? "none" :
      b2.ended < returned.clicked ? "completed" : "in-flight";
    if (!prefetchEnabled) {
      assert.equal(prefetch, "none");
    } else if (scenario === "rapid") {
      assert.notEqual(prefetch, "none");
      if (run.latency) assert.equal(prefetch, "in-flight");
    } else {
      assert.equal(prefetch, scenario);
    }
    const freshRevision = prefetch === "completed" ? 3 : 2;
    assert.equal(returned.fresh.revision, freshRevision);
    assert.equal(queueCount("b"), freshRevision);
    const cached = prefetchAB || prefetchEnabled;
    const firstRevision = prefetch === "completed" ? 2 : 1;
    assert.equal(returned.first.revision, cached ? firstRevision : freshRevision);
    assert.equal(returned.first.refreshing, cached);
    const freshRequest = run.requests.find((r) => r.env === "b" && r.revision === freshRevision);
    if (cached && run.latency) assert(returned.first.at < freshRequest.ended);

    return { cold, returnedToA, returned, prefetch, network, ...run };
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

    const scenarios = prefetchAB
      ? [0, 400].flatMap((latency) => ["rapid", "completed", "no-return"].map((scenario) => [latency, scenario]))
      : [[0, "completed"], [400, "completed"], [400, "in-flight"]];
    for (const [latency, scenario] of scenarios) {
      for (let index = -1; index < count; index++) {
        for (const variant of index % 2 ? ["patch", "base"] : ["base", "patch"]) {
          Object.assign(run, { variant, latency, discovery: 0, documents: 0, stats: { a: 0, b: 0, c: 0 }, requests: [], invalidHeaders: [] });
          process.stderr.write(`${latency}ms ${scenario} ${variant} ${index < 0 ? "warmup" : index + 1}\n`);
          const result = await sample(browser, run, url, scenario);
          if (index >= 0) samples.push({ ...result, scenario });
        }
      }
    }
    console.log(JSON.stringify({ browserVersion, prefetchAB, samples }, null, 2));
  } finally {
    await browser?.close();
    server.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
