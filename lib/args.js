// Разбор аргументов командной строки.

const DEFAULTS = {
  url: "https://proof.ovh.net/files/10Mb.dat",
  count: 10,
  timeoutSec: 60,
  warmup: 0,
  parallel: 1,
  json: false,
  progress: true,
};

const USAGE = `Использование: node speedtest.js [url] [параметры]

  url                  адрес для скачивания (по умолчанию ${DEFAULTS.url})
  -n, --count N        сколько запросов учитывать (по умолчанию ${DEFAULTS.count})
  -w, --warmup N       сколько запросов сделать до замера и не учитывать (по умолчанию ${DEFAULTS.warmup})
  -p, --parallel N     сколько запросов выполнять одновременно (по умолчанию ${DEFAULTS.parallel}, то есть по очереди)
  -t, --timeout S      таймаут одного запроса в секундах (по умолчанию ${DEFAULTS.timeoutSec})
      --json           вывести результат в JSON
      --no-progress    не показывать живой прогресс
  -h, --help           эта справка`;

// Возвращает объект настроек или { help: true }. При ошибке бросает исключение.
function parseArgs(argv) {
  const options = { ...DEFAULTS };
  let urlGiven = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    switch (arg) {
      case "-h":
      case "--help":
        return { help: true };
      case "-n":
      case "--count":
        options.count = parseInteger(argv[++i], arg, 1);
        break;
      case "-w":
      case "--warmup":
        options.warmup = parseInteger(argv[++i], arg, 0);
        break;
      case "-p":
      case "--parallel":
        options.parallel = parseInteger(argv[++i], arg, 1);
        break;
      case "-t":
      case "--timeout":
        options.timeoutSec = parseInteger(argv[++i], arg, 1);
        break;
      case "--json":
        options.json = true;
        break;
      case "--no-progress":
        options.progress = false;
        break;
      default:
        if (arg.startsWith("-")) throw new Error(`Неизвестный параметр: ${arg}`);
        if (urlGiven) throw new Error(`Лишний аргумент: ${arg}`);
        options.url = arg;
        urlGiven = true;
    }
  }

  options.url = validateUrl(options.url);
  return options;
}

function parseInteger(value, flag, min) {
  const n = Number(value);
  if (value === undefined || !Number.isInteger(n) || n < min) {
    throw new Error(`${flag} ожидает целое число не меньше ${min}`);
  }
  return n;
}

function validateUrl(value) {
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`Некорректный адрес: ${value}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Поддерживаются только http:// и https://");
  }
  return parsed.href;
}

module.exports = { parseArgs, DEFAULTS, USAGE };
