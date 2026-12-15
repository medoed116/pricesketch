# Kill Zones16.1 — фактическая валидация

Актуальный внешний слой16.1.2: [session-range Chart Integration](kill-zones-chart.md). PR130 объединён (`1842a81`), baseline609. Ниже сохраняется спецификация/история приёмки независимого ядра; его API не заменён проекцией.

База `69524721cf7b5e65dfbbd9599744411618d42f45` (main после PR129). Изменения вычислителей ограничены новым `src/trading-intelligence/time/`: zoned-clock, profiles, contracts, engine. Existing SMC/Indicator Engine, Worker Protocol, Chart Projection, UI, рыночные данные, настройки/разметка и защитные бюджеты не изменены.

## Независимость эталонов

`tests/fixtures/kill-zones/manual.ts` задаёт UTC-строки вручную, без production resolver. NIST подтверждает даты DST США2026.25 адресных тестов проверяют:

- winter/summer NY; March8 gap, November1 fold earlier/later/reject;
- несовпадающие переходы NY/London в марте/октябре; MSK/Kolkata и получасовой Lord Howe, отсутствующий день Apia;
- overnight на23/25-часовых сутках, равенство start/end, нулевое пересечение, crossing3h/дневных/многодневных свечей;
- weekdays/weekends, отсутствие баров, incomplete data, open/delayed/packet/asOf, cumulative availableAt;
- каждый небольшой исторический префикс — полные observations/instances и firstObserved; простой независимый линейный overlap oracle использует вручную заданные UTC boundaries;
- manual canonical full instance ID, равные геометрии разных окон, version/timeRulesVersion/context/tickSize и порядок свойств;
- timezone устройства UTC/MSK/Los Angeles/Tokyo не меняет result;
- некорректные IANA/даты/HH:mm/DST policy, sparse/duplicate/unknown options, zero windows, unsupported sub-ms bar timestamps;
- исключённая конечная полночь не пытается разрешать неиспользуемое окно DST следующего дня.

Не доказаны все исторические переходы каждой IANA зоны и равенство разных runtime tzdb. Данные тестов не доказывают авторскую ICT-эквивалентность и не являются статистикой стратегии. UI не подключён; мобильный/Chromium runtime этого нового ядра отдельно не сертифицирован.

## Бенчмарки

[Финальный JSONL](benchmark-kill-zones-release.jsonl): каждый размер/сценарий в отдельном Bun1.4.5 процессе. Вход minute —1m с2026-02-15, coarse-overlap —3h на той же начальной дате (50000 баров охватывают синтетические будущие годы с runtime extrapolated tz rules). Все входы синтетические, это не котировки. Проверяется processedBars=count и реальное наличие crossing в coarse workload.

`calculationMs` — один полный batch вызов без сериализации; отдельно byteCountMs. JSON-equivalent считается по scalar/record, без материализации полной строки70MB. Фиксируются baseline/afterInput/afterCalculation/afterByteCount RSS/heap и OS maxRSS. Этот maxRSS всего дочернего процесса включает runtime/input/output/счёт размера; он не является точной retained memory ядра, sampled peak или доказательством mobile RAM. GC/освобождение RAM не сертифицировались. Измерения единичные, не статистическая медиана; параллельно работали общие тесты, CPU contention возможен. Первые промежуточные измерения сохранены в work-артефактах, не объявляются финальными.

| Бары | Сценарий | Расчёт ms | Окна | Matches/crossing | JSON bytes | OS maxRSS MiB |
|---:|---|---:|---:|---:|---:|---:|
|500|minute|84.47|2|320/0|352487|47.9|
|5000|minute|203.96|14|2400/0|2789172|62.1|
|50000|minute|1496.31|139|22920/0|26950591|90.7|
|500|coarse-overlap|105.43|250|416/334|705947|57.9|
|5000|coarse-overlap|931.74|2498|4219/3280|7102685|69.3|
|50000|coarse-overlap|10097.45|24982|41548/33435|70502915|160.8|

Воспроизведение: `bun scripts/benchmark-kill-zones.ts 500 minute`, затем5000/50000; повторить с `coarse-overlap`. Каждый запуск отдельный процесс, stdout — одна JSONL строка. Новые зависимости не устанавливались. Крупный результат не отправляется в UI/Worker; перед будущей интеграцией нужны существующие budgets/transport и отдельные mobile measurements.

## Незакрытые критерии

Первичные ICT lectures/версии часов и DST, авторский NY PM, применимость часов к MOEX и полнота торговых сессий остаются открытыми. Реализовано вычислительное ядро с explicit custom/project-experimental profiles; подтверждённого author-verified ICT preset нет. Следующий шаг — независимый аудит16.1;16.2 не реализуется.

## Итог проверок перед PR

`bun test`:598 pass,0 fail,76 файлов;25 новых адресных тестов. `bun run build` и существующий isolated smoke build (`bun x vite build --config tests/worker-smoke/vite.config.ts`) — success. Локальные markdown-ссылки проверены. Итоговый diff содержит только новое временное ядро/fixtures/benchmark и разрешённые документы контекста; существующие вычислители/Worker/UI/data/settings не затронуты. CI актуального PR HEAD проверяется отдельно в GitHub, локальный успех его не заменяет.

## Подэтап16.1.1

[Hardening/performance](kill-zones-hardening.md) дополняет исходную приёмку:25 прежних Kill Zones тестов и весь baseline598 сохраняются; добавлены regression/every-prefix/differential/resource/cache tests. Замороженная08d2 используется как независимая неизменённая реализация, кроме явно подтверждённых дефектов. Матрица500/1000/2000/3264/5000/50000,3 повтора, median/max, formatToParts, полные hashes и отдельный cleanup RSS/heap сохранены в новых JSONL. Исходные бенчмарки выше не переписываются.
