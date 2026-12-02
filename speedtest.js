#!/usr/bin/env node
// Замер скорости скачивания: 10 запросов по очереди к одному адресу.
// Скорость в Мбит/с = байты * 8 / секунды / 1 000 000.

const DEFAULT_URL = "https://proof.ovh.net/files/10Mb.dat";
const REQUESTS = 10;
const TIMEOUT_MS = 60_000;
const SMALL_RESPONSE_BYTES = 1_000_000;

// Один запрос: время от отправки до последнего байта тела и число байт тела.
async function measure(url) {
  const start = performance.now();
  const response = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!response.ok) {
    throw new Error(`сервер ответил ${response.status} ${response.statusText}`);
  }

  // Читаем тело потоком и считаем байты, не храня файл в памяти.
  let bytes = 0;
  for await (const chunk of response.body) {
    bytes += chunk.length;
  }
  return { bytes, seconds: (performance.now() - start) / 1000 };
}

async function main() {
  const url = process.argv[2] ?? DEFAULT_URL;
  try {
    new URL(url);
  } catch {
    console.error(`Некорректный адрес: ${url}`);
    process.exit(2);
  }

  console.log(`Адрес: ${url}`);
  let totalBytes = 0;
  let totalSeconds = 0;

  for (let i = 1; i <= REQUESTS; i++) {
    let result;
    try {
      result = await measure(url);
    } catch (err) {
      // fetch прячет настоящую причину (ECONNREFUSED, DNS и т. п.) в err.cause.
      console.error(`Запрос ${i} не удался: ${err.cause?.message ?? err.message}`);
      process.exit(1);
    }
    totalBytes += result.bytes;
    totalSeconds += result.seconds;
    console.log(`Запрос ${i}/${REQUESTS}: ${result.seconds.toFixed(3)} с, ${(result.bytes / 1e6).toFixed(2)} МБ`);

    if (i === 1 && result.bytes < SMALL_RESPONSE_BYTES) {
      console.warn("Внимание: ответ меньше 1 МБ, время уйдёт в основном на соединение, скорость будет занижена.");
    }
  }

  const mbps = (totalBytes * 8) / totalSeconds / 1e6;
  console.log("");
  console.log(`Среднее время запроса: ${(totalSeconds / REQUESTS).toFixed(3)} с`);
  console.log(`Скачано всего:         ${(totalBytes / 1e6).toFixed(2)} МБ (${totalBytes} байт)`);
  console.log(`Скорость скачивания:   ${mbps.toFixed(2)} Мбит/с`);
}

main();
