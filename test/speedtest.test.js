// Тесты: чистые функции и запуск против локального HTTP-сервера. Интернет не нужен.
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const http = require("node:http");
const path = require("node:path");
const { execFile } = require("node:child_process");

const { parseArgs, DEFAULTS } = require("../lib/args");
const { mbps, median, describe, summarize } = require("../lib/stats");
const { runBenchmark } = require("../lib/measure");
const { smallResponseWarning, SMALL_RESPONSE_BYTES } = require("../lib/output");

// Локальный сервер. Считает обращения и максимум одновременных запросов.
let server;
let base;
const stats = { hits: 0, active: 0, maxActive: 0 };

before(async () => {
  server = http.createServer((req, res) => {
    const url = new URL(req.url, "http://x");
    stats.hits++;
    stats.active++;
    stats.maxActive = Math.max(stats.maxActive, stats.active);
    res.on("close", () => stats.active--);

    if (url.pathname === "/file") {
      const size = Number(url.searchParams.get("size"));
      const delay = Number(url.searchParams.get("delay") ?? 0);
      res.setHeader("Content-Length", size);
      setTimeout(() => res.end(Buffer.alloc(size)), delay);
    } else if (url.pathname === "/chunked") {
      // Без Content-Length: тело приходит кусками (Transfer-Encoding: chunked).
      res.write(Buffer.alloc(300_000));
      setTimeout(() => res.end(Buffer.alloc(200_000)), 30);
    } else if (url.pathname === "/redirect") {
      res.writeHead(302, { Location: "/file?size=1234" }).end();
    } else if (url.pathname === "/hang") {
      // Не отвечаем вовсе — для проверки таймаута.
    } else {
      res.writeHead(404).end("not found");
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => {
  server.closeAllConnections();
  server.close();
});

function resetStats() {
  stats.hits = 0;
  stats.maxActive = 0;
}

const opts = (url, extra = {}) => ({ url: base + url, count: 3, warmup: 0, parallel: 1, timeoutSec: 5, ...extra });

// --- аргументы ---

test("адрес по умолчанию и значения по умолчанию", () => {
  const o = parseArgs([]);
  assert.equal(o.url, "https://proof.ovh.net/files/10Mb.dat");
  assert.equal(o.count, 10);
  assert.equal(o.parallel, 1);
  assert.equal(o.warmup, 0);
  assert.deepEqual(o, { ...DEFAULTS });
});

test("параметры командной строки", () => {
  const o = parseArgs(["http://a.b/c", "-n", "5", "--warmup", "1", "-p", "4", "-t", "9", "--json", "--no-progress"]);
  assert.deepEqual(o, { url: "http://a.b/c", count: 5, warmup: 1, parallel: 4, timeoutSec: 9, json: true, progress: false });
});

test("неверные аргументы отклоняются", () => {
  assert.throws(() => parseArgs(["ftp://x"]), /http/);
  assert.throws(() => parseArgs(["не адрес"]), /Некорректный/);
  assert.throws(() => parseArgs(["-n", "0"]), /-n/);
  assert.throws(() => parseArgs(["-n"]), /-n/);
  assert.throws(() => parseArgs(["-w", "-1"]), /-w/);
  assert.throws(() => parseArgs(["--bogus"]), /Неизвестный/);
  assert.throws(() => parseArgs(["http://a", "http://b"]), /Лишний/);
  assert.deepEqual(parseArgs(["-h"]), { help: true });
});

// --- статистика ---

test("мегабиты в секунду", () => {
  assert.equal(mbps(1_000_000, 1), 8);
  assert.equal(mbps(125_000, 0.5), 2);
  assert.equal(mbps(100, 0), 0);
});

test("медиана и разброс", () => {
  assert.equal(median([3, 1, 2]), 2);
  assert.equal(median([4, 1, 3, 2]), 2.5);
  const d = describe([2, 4, 4, 4, 5, 5, 7, 9]);
  assert.deepEqual(d, { mean: 5, median: 4.5, min: 2, max: 9, stddev: 2 });
});

test("общая скорость считается по времени всей серии", () => {
  const r = { bytes: 500_000, seconds: 1, ttfbSeconds: 0.1, transferSeconds: 0.9 };
  const s = summarize([r, r], 2);
  assert.equal(s.totalBytes, 1_000_000);
  assert.equal(s.mbps, 4);
  assert.equal(s.megabytesPerSecond, 0.5);
  assert.equal(s.requestMbps.median, 4);
});

test("предупреждение о маленьком ответе", () => {
  assert.match(smallResponseWarning(1234), /всего 0\.00 МБ \(1234 байт\)/);
  assert.equal(smallResponseWarning(SMALL_RESPONSE_BYTES), null);
});

// --- сеть ---

test("считает байты тела с Content-Length", async () => {
  const { results } = await runBenchmark(opts("/file?size=1000000"));
  assert.equal(results.length, 3);
  for (const r of results) {
    assert.equal(r.bytes, 1_000_000);
    assert.ok(r.seconds >= r.ttfbSeconds && r.ttfbSeconds > 0);
    assert.ok(Math.abs(r.seconds - r.ttfbSeconds - r.transferSeconds) < 1e-9);
  }
});

test("считает байты chunked-ответа и проходит редиректы", async () => {
  const chunked = await runBenchmark(opts("/chunked", { count: 1 }));
  assert.equal(chunked.results[0].bytes, 500_000);
  const redirected = await runBenchmark(opts("/redirect", { count: 1 }));
  assert.equal(redirected.results[0].bytes, 1234);
});

test("по умолчанию запросы строго по очереди", async () => {
  resetStats();
  await runBenchmark(opts("/file?size=1000&delay=30", { count: 4 }));
  assert.equal(stats.hits, 4);
  assert.equal(stats.maxActive, 1);
});

test("параллельный режим действительно параллелен", async () => {
  resetStats();
  const { results } = await runBenchmark(opts("/file?size=1000&delay=50", { count: 6, parallel: 3 }));
  assert.equal(results.length, 6);
  assert.ok(results.every((r) => r.bytes === 1000));
  assert.equal(stats.maxActive, 3);
});

test("прогрев делает запросы, но не учитывает их", async () => {
  resetStats();
  const phases = [];
  const { results } = await runBenchmark(opts("/file?size=10", { count: 2, warmup: 2 }), {
    onPhase: (p) => phases.push(p),
  });
  assert.equal(stats.hits, 4);
  assert.equal(results.length, 2);
  assert.deepEqual(phases, ["warmup", "measure"]);
});

test("прогресс получает все байты", async () => {
  let seen = 0;
  await runBenchmark(opts("/chunked", { count: 2 }), { onBytes: (n) => (seen += n) });
  assert.equal(seen, 1_000_000);
});

test("ответ не 2xx — ошибка с номером запроса", async () => {
  await assert.rejects(runBenchmark(opts("/nope")), (err) => {
    assert.equal(err.label, "1/3");
    assert.match(err.message, /404/);
    return true;
  });
});

test("таймаут", async () => {
  await assert.rejects(runBenchmark(opts("/hang", { count: 1, timeoutSec: 1 })), /таймаут/);
});

// --- командная строка ---

function cli(args) {
  return new Promise((resolve) => {
    execFile(process.execPath, [path.join(__dirname, "..", "speedtest.js"), ...args], (error, stdout, stderr) =>
      resolve({ code: error ? error.code : 0, stdout, stderr }),
    );
  });
}

test("CLI: JSON-отчёт", async () => {
  const { code, stdout } = await cli([`${base}/file?size=200000`, "-n", "3", "--json"]);
  assert.equal(code, 0);
  const report = JSON.parse(stdout);
  assert.equal(report.requests.length, 3);
  assert.equal(report.summary.totalBytes, 600_000);
  assert.ok(report.summary.mbps > 0);
});

test("CLI: текстовый отчёт", async () => {
  const { code, stdout } = await cli([`${base}/file?size=200000`, "-n", "2"]);
  assert.equal(code, 0);
  assert.match(stdout, /Скорость скачивания: +[\d.]+ Мбит\/с/);
  assert.match(stdout, /0\.40 МБ \(400000 байт\)/);
});

test("CLI: маленький ответ — предупреждение один раз, в stderr и в JSON", async () => {
  const text = await cli([`${base}/file?size=1000`, "-n", "3"]);
  assert.equal(text.code, 0);
  assert.equal(text.stderr.match(/Внимание: ответ всего/g).length, 1);
  assert.doesNotMatch(text.stdout, /Внимание/);

  const json = await cli([`${base}/file?size=1000`, "-n", "2", "--json"]);
  assert.equal(JSON.parse(json.stdout).warnings.length, 1);
  assert.equal(json.stderr, "");

  const big = await cli([`${base}/file?size=1000000`, "-n", "1", "--json"]);
  assert.deepEqual(JSON.parse(big.stdout).warnings, []);
});

test("CLI: коды выхода при ошибках", async () => {
  const failed = await cli([`${base}/nope`, "-n", "1"]);
  assert.equal(failed.code, 1);
  assert.match(failed.stderr, /Запрос 1\/1 не удался: сервер ответил 404/);
  const badArgs = await cli(["-n", "abc"]);
  assert.equal(badArgs.code, 2);
});
