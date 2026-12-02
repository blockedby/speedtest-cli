// Сетевая часть: один запрос и серия запросов.

// Ошибка конкретного запроса: помним его номер, чтобы показать пользователю.
class RequestError extends Error {
  constructor(label, cause) {
    super(describe(cause));
    this.name = "RequestError";
    this.label = label;
    this.cause = cause;
  }
}

function describe(err) {
  if (err?.name === "TimeoutError") return "таймаут";
  // fetch прячет настоящую причину (ECONNREFUSED, DNS и т. п.) в err.cause.
  return err?.cause?.message ?? err?.message ?? String(err);
}

// Один запрос с полным чтением тела.
//   seconds         — от отправки запроса до последнего байта тела;
//   ttfbSeconds     — от отправки до получения заголовков ответа (time to first byte);
//   transferSeconds — передача тела: seconds - ttfbSeconds.
// onBytes(n) вызывается на каждый полученный кусок тела, для живого прогресса.
async function measureOnce(url, { timeoutSec, signal, onBytes } = {}) {
  const signals = [AbortSignal.timeout(timeoutSec * 1000)];
  if (signal) signals.push(signal);

  const start = performance.now();
  const response = await fetch(url, {
    signal: AbortSignal.any(signals),
    headers: { "Cache-Control": "no-cache" },
  });
  const ttfbSeconds = (performance.now() - start) / 1000;

  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`сервер ответил ${response.status} ${response.statusText}`.trim());
  }

  // Тело читаем потоком: считаем байты и не держим файл в памяти.
  let bytes = 0;
  if (response.body) {
    for await (const chunk of response.body) {
      bytes += chunk.byteLength;
      onBytes?.(chunk.byteLength);
    }
  }

  const seconds = (performance.now() - start) / 1000;
  return { bytes, seconds, ttfbSeconds, transferSeconds: seconds - ttfbSeconds };
}

// Серия: сначала warmup запросов прогрева (не учитываются), потом count учитываемых.
// parallel — сколько учитываемых запросов идёт одновременно; 1 = строго по очереди.
// hooks: onPhase(name), onBytes(n), onResult(index, result) — для вывода прогресса.
async function runBenchmark({ url, count, warmup = 0, parallel = 1, timeoutSec }, hooks = {}) {
  // Если один запрос упал, этим сигналом обрываем остальные параллельные.
  const abort = new AbortController();
  const request = (label) =>
    measureOnce(url, { timeoutSec, signal: abort.signal, onBytes: hooks.onBytes }).catch((err) => {
      abort.abort();
      throw new RequestError(label, err);
    });

  if (warmup > 0) {
    hooks.onPhase?.("warmup");
    for (let i = 1; i <= warmup; i++) await request(`прогрев ${i}/${warmup}`);
  }

  hooks.onPhase?.("measure");
  const results = new Array(count);
  let next = 0;
  const started = performance.now();

  // Каждый «поток» берёт следующий номер запроса, пока они не кончатся.
  // При parallel = 1 поток один, и запросы идут строго последовательно.
  async function worker() {
    while (next < count) {
      const index = next++;
      const result = await request(`${index + 1}/${count}`);
      results[index] = result;
      hooks.onResult?.(index + 1, result);
    }
  }
  await Promise.all(Array.from({ length: Math.min(parallel, count) }, worker));

  const wallSeconds = (performance.now() - started) / 1000;
  return { results, wallSeconds };
}

module.exports = { measureOnce, runBenchmark, RequestError };
