// Вывод: живой прогресс, текстовый отчёт и JSON.

const { mbps } = require("./stats");

const mb = (bytes) => (bytes / 1e6).toFixed(2);
const sec = (s) => `${s.toFixed(3)} с`;

// Живой прогресс одной строкой в stderr: сколько скачано и текущая скорость.
// Строка перерисовывается не чаще раза в 100 мс; stdout остаётся чистым для результатов.
function createProgress(stream, enabled) {
  const noop = { start() {}, add() {}, clear() {} };
  if (!enabled) return noop;

  let label = "";
  let bytes = 0;
  let started = 0;
  let lastDraw = 0;
  let visible = false;

  return {
    // Начать новый отсчёт: прогрев или основной замер.
    start(newLabel) {
      label = newLabel;
      bytes = 0;
      started = performance.now();
    },
    add(n) {
      bytes += n;
      const now = performance.now();
      if (now - lastDraw < 100) return;
      lastDraw = now;
      const speed = mbps(bytes, (now - started) / 1000);
      stream.write(`\r\x1b[K${label}: ${mb(bytes)} МБ, ${speed.toFixed(2)} Мбит/с`);
      visible = true;
    },
    // Стереть строку прогресса перед обычным выводом.
    clear() {
      if (visible) stream.write("\r\x1b[K");
      visible = false;
    },
  };
}

function header(options) {
  const mode = options.parallel > 1 ? `одновременно по ${options.parallel}` : "по очереди";
  const warmup = options.warmup > 0 ? `, прогрев: ${options.warmup} (не учитывается)` : "";
  return `Адрес: ${options.url}\nЗапросов: ${options.count}, ${mode}${warmup}\n\n` +
    " #   всего      до ответа  передача   объём      скорость";
}

function resultLine(index, r) {
  return `${String(index).padStart(2)}   ${sec(r.seconds).padEnd(9)}  ${sec(r.ttfbSeconds).padEnd(9)}  ` +
    `${sec(r.transferSeconds).padEnd(9)}  ${(mb(r.bytes) + " МБ").padEnd(9)}  ${mbps(r.bytes, r.seconds).toFixed(2)} Мбит/с`;
}

function spread(d, fmt) {
  return `среднее ${fmt(d.mean)}, медиана ${fmt(d.median)}, мин ${fmt(d.min)}, макс ${fmt(d.max)}, σ ${fmt(d.stddev)}`;
}

function summaryText(s, count) {
  const speed = (v) => `${v.toFixed(2)} Мбит/с`;
  return [
    "",
    `Итого, запросов: ${count}`,
    `  Время запроса:        ${spread(s.seconds, sec)}`,
    `  До ответа (TTFB):     ${spread(s.ttfbSeconds, sec)}`,
    `  Передача тела:        ${spread(s.transferSeconds, sec)}`,
    `  Скорость запроса:     ${spread(s.requestMbps, speed)}`,
    `  Скачано всего:        ${mb(s.totalBytes)} МБ (${s.totalBytes} байт) за ${sec(s.wallSeconds)}`,
    `  Скорость скачивания:  ${speed(s.mbps)} (${s.megabytesPerSecond.toFixed(2)} МБ/с)`,
  ].join("\n");
}

// Меньше этого объёма время запроса в основном уходит на соединение и ожидание ответа,
// поэтому скорость получается заниженной и меряет скорее задержку, чем канал.
const SMALL_RESPONSE_BYTES = 1_000_000;

function smallResponseWarning(bytes) {
  if (bytes >= SMALL_RESPONSE_BYTES) return null;
  return `Внимание: ответ всего ${mb(bytes)} МБ (${bytes} байт). На таком объёме время уходит в основном ` +
    `на соединение и ожидание ответа, скорость будет занижена. Лучше взять файл от нескольких МБ.`;
}

function jsonReport(options, results, summary, warnings = []) {
  return JSON.stringify(
    {
      url: options.url,
      count: options.count,
      warmup: options.warmup,
      parallel: options.parallel,
      units: { bytes: "байты", seconds: "секунды", mbps: "Мбит/с (10^6 бит/с)", megabytesPerSecond: "МБ/с (10^6 байт/с)" },
      requests: results.map((r, i) => ({ index: i + 1, ...r, mbps: mbps(r.bytes, r.seconds) })),
      summary,
      warnings,
    },
    null,
    2,
  );
}

module.exports = {
  createProgress,
  header,
  resultLine,
  summaryText,
  smallResponseWarning,
  jsonReport,
  SMALL_RESPONSE_BYTES,
};
