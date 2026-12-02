#!/usr/bin/env node
// Замер скорости скачивания: серия GET-запросов к одному адресу.
// Скорость в Мбит/с = байты * 8 / секунды / 1 000 000 (десятичные мегабиты, как в speedtest).

const { parseArgs, USAGE } = require("./lib/args");
const { runBenchmark } = require("./lib/measure");
const { summarize } = require("./lib/stats");
const {
  createProgress,
  header,
  resultLine,
  summaryText,
  smallResponseWarning,
  jsonReport,
} = require("./lib/output");

async function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (err) {
    console.error(`Ошибка: ${err.message}\n\n${USAGE}`);
    return 2;
  }
  if (options.help) {
    console.log(USAGE);
    return 0;
  }

  // Прогресс только в живом терминале и не в режиме JSON.
  const progress = createProgress(process.stderr, options.progress && !options.json && process.stderr.isTTY);
  const print = (line) => {
    if (options.json) return;
    progress.clear();
    console.log(line);
  };

  print(header(options));

  // Размер ответа узнаём из первого же завершённого запроса — без отдельного HEAD,
  // который сервер может не поддерживать или ответить без Content-Length.
  const warnings = [];
  const checkSize = (result) => {
    if (warnings.length > 0) return;
    const warning = smallResponseWarning(result.bytes);
    if (!warning) return;
    warnings.push(warning);
    if (!options.json) {
      progress.clear();
      console.error(warning);
    }
  };

  let run;
  try {
    run = await runBenchmark(options, {
      onPhase: (phase) => progress.start(phase === "warmup" ? "прогрев" : "замер"),
      onBytes: (n) => progress.add(n),
      onResult: (index, result) => {
        print(resultLine(index, result));
        checkSize(result);
      },
    });
  } catch (err) {
    progress.clear();
    console.error(`Запрос ${err.label ?? "?"} не удался: ${err.message}`);
    return 1;
  }
  progress.clear();

  const summary = summarize(run.results, run.wallSeconds);
  if (options.json) {
    console.log(jsonReport(options, run.results, summary, warnings));
  } else {
    console.log(summaryText(summary, options.count));
  }
  return 0;
}

main().then((code) => {
  process.exitCode = code;
});
