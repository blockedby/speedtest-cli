// Статистика и единицы измерения.

// Мегабиты в секунду (десятичные): байты * 8 / секунды / 1 000 000.
function mbps(bytes, seconds) {
  return seconds > 0 ? (bytes * 8) / seconds / 1e6 : 0;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// Среднее, медиана, минимум, максимум и стандартное отклонение (по генеральной совокупности).
function describe(values) {
  const mean = values.reduce((sum, v) => sum + v, 0) / values.length;
  const variance = values.reduce((sum, v) => sum + (v - mean) ** 2, 0) / values.length;
  return {
    mean,
    median: median(values),
    min: Math.min(...values),
    max: Math.max(...values),
    stddev: Math.sqrt(variance),
  };
}

// Сводка по учитываемым запросам.
// Общая скорость = все байты / время всей серии (от начала первого до конца последнего).
// При запросах по очереди это сумма их времён; при параллельных — реальное время работы канала.
function summarize(results, wallSeconds) {
  const totalBytes = results.reduce((sum, r) => sum + r.bytes, 0);
  const speed = mbps(totalBytes, wallSeconds);
  return {
    totalBytes,
    wallSeconds,
    seconds: describe(results.map((r) => r.seconds)),
    ttfbSeconds: describe(results.map((r) => r.ttfbSeconds)),
    transferSeconds: describe(results.map((r) => r.transferSeconds)),
    requestMbps: describe(results.map((r) => mbps(r.bytes, r.seconds))),
    mbps: speed,
    megabytesPerSecond: speed / 8,
  };
}

module.exports = { mbps, median, describe, summarize };
