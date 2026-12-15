# 16.1.2 — Kill Zones session range

База1842a81e7259683f7e92647a5c7ea73dd909dd84, PR130 объединён,609 tests baseline. Отдельная интеграция;16.2 не начинается.

## Спецификация до реализации

Общий internal interval plan переиспользуется batch killZones и projection; публичные ID/observations/DST/time policies не меняются. Projection не создаёт KillZonesResult. Для каждого встреченного окна один box с ID исходного interval, windowId/label/start/end/high/low, status current/ended и range observed/partial/unavailable. Данные только closedPrefix. Полностью contained бары дают high=max(high),low=min(low). Crossing исключаются из экстремумов; неизвестное внутрисвечное движение не реконструируется. На3h NY AM может не иметь ни одного contained бара: численной зоны нет, статус объясняет это. Flat range допустим, рисуется линия.

Status ended означает только asOf≥end, не полноту данных. Partial: crossing, разрыв, начало анализа внутри окна, либо законченный по часам интервал без покрытия до end. Observed — непрерывные доступные contained бары, dataCompleteness остаётся unknown. Открытый хвост графика не используется; current означает накопление закрытых баров, не live high/low открытой свечи. Поздние данные могут уточнить диапазон; это не подтверждённый торговый сигнал. Каждая версия результата detached, ID интервала неизменен.

Renderer: время start/end интерполируется между реальными chart bar coordinates (не поиск только точной свечи), вне истории применяется ограниченная экстраполяция последнего шага для геометрии, не календарная агрегация. Мягкий box, dashed High/Low внутри/с ограниченным продолжением вправо, короткая подпись; current отмечен многоточием, partial знаком≈. Без autoscale побочных эффектов, статистических таблиц и сигналов. Порядок общего interval plan детерминирован. Метки избегают совпадений в пикселях, зоны не удаляются.

Отдельный module Worker `kill-zone-chart-v1`: один in-flight, latest-generation controller прекращает устаревший Worker. Input/profile preflight до postMessage, detached structured clone transport, проверка envelope/requestId/context/result перед публикацией. Cancel/timeout/error/pagehide очищают timer/listeners/result/Worker. Ошибка явно видна; нет синхронного fallback. Прежние9 Worker API и budgets не меняются.

Собственные limits: production500 закрытых баров; отдельные диагностические вызовы до50000, максимум4000 boxes,4Mi UTF16 budget payload; preflight schedule/matches/identity из принятого ядра сохраняется консервативно, даже если projection легче batch. Отказ атомарный, без усечения. Глубина настройки может уменьшать окно; larger shared depth не расширяет KZ cap. Другие4 тяжёлых Chart Projection3264/raw1000 сохранены. Default500, история графика/разметка не удаляются. Большие benchmark не авторизуют увеличение production.

Настройки в существующем localStorage namespace pricesketch.smc.kill-zones: enabled(false), NY experimental/custom profile, IANA/DST policies, enabled windows, дни начала, цвет каждого окна, box opacity, lines hidden/inside/extend + extensionMinutes, lineWidth/dash, labels/fontSize, current, historyDepth. NY PM отсутствует. Авторские часы ICT, runtime tzdb и MOEX остаются открытыми; это session range известных баров, не отдельный независимый Session High/Low индикатор.

## Фактическая приёмка и воспроизведение

Новые тесты `tests/kill-zone-projection.test.ts`/`kill-zone-worker.test.ts`: ручные high/low/flat/negative, crossing-only, each prefix, DST/overnight/overlap, gaps, open/delayed/packet/asOf, immutable ownership, settings round-trip, preflight/budgets, malformed/stale/context responses, timeout/backpressure/cancellation. Заморожен `tests/helpers/kill-zones-1842.ts` из принятого1842: изменены только import paths, не математика. Полный batch до/после извлечения core сравнивается с ним; независимый reducer диапазонов читает его observations, не production projection. Прежние609 тестов сохранены.

[Первый Chromium JSONL](kill-zones-chart-browser.jsonl), [финальный проход](kill-zones-chart-browser-final.jsonl): настоящий module Worker/Vite preview `/pricesketch/`, не simulated transport. Реальные Lightweight Charts primitives и canvas fill/stroke/text проверены на3h, 320/360/390/430 portrait и844×390 landscape. Проверены footer ниже scroll,44px controls, scroll/zoom, custom timezone, persistence/reload, open/closed update, быстрый OLD/1m→LATEST/1h, отключение и cleanup. Совместно включены четыре прежних adapters с непустыми shapes/3264; KZ собственный500,250 interval records,124 с численным диапазоном,126 crossing-only,62partial. Меню/renderer в изолированном harness импортируются непосредственно из production; котировки синтетические, это не проверка доступности MOEX. Наличие canvas вызовов не доказывает пиксельную читаемость всех наложений или FPS телефона. После визуальной проверки подписи используют двумерные collision cells, а продление линий сохраняется, даже если сам box за левым краем (адресная регрессия). Финальный smoke дополнительно проверяет выключение всех окон без создания Worker и восстановление. Один промежуточный проход остановился из-за неоднозначного test locator двух output; исправлен только selector, неполный прогон не объявляется успешным.

[Production-app smoke](kill-zones-chart-app.jsonl): настоящий основной Vite build, menu lazy mount/KZ settings, прежние SMA настройки и неизменность сохранённого drawing document в IndexedDB после toggles/reload. Внешние MOEX-запросы заблокированы; полноценное интерактивное редактирование рисунка в этом smoke не проверялось, математические/рисовальные прежние unit tests проходят отдельно.

Для5001m: первый browser RTT31.8ms/расчёт12.3ms/heartbeat18.7ms; финальный RTT33.6ms/расчёт8.8ms/apply0.1ms/heartbeat20.4ms,2boxes,3044bytes JSON-эквивалента. Verification/сериализация измеренного результата выполнены после latency interval.1000 в обычном Worker намеренно отказан локальным preflight; диагностический compute отдельно допускает50000. Все созданные Workers завершены; это не доказательство немедленного освобождения RSS.

```sh
bun test
bun run build
bun x vite build --config tests/worker-smoke/vite.config.ts
bun x vite preview --config tests/worker-smoke/vite.config.ts --host 127.0.0.1 --port 4264
PLAYWRIGHT_MODULE=/path/to/playwright-core node scripts/check-kill-zones-chart.cjs
# Отдельный процесс для каждого размера/шага/режима:
bun scripts/benchmark-kill-zone-projection.ts 500 minute projection
#500/1000/2000/3264/5000/50000; minute|3h; batch|projection
```

## Изолированные CPU/память benchmark

[JSONL](benchmark-kill-zone-projection.jsonl):24 независимых процесса,3 повтора; baseline/afterInput/before/after/afterGC heap/RSS, OS process peak, median/max, output counts/размер. Byte count по отдельным records без монолитного JSON полного результата; `jsonBytesEstimate` включает приблизительную punctuation (не физический structured-clone размер). Peaks включают runtime/input/расчёт/подсчёт/GC, не точная память только ядра. Часть прогонов пересекалась с Chromium smoke; CPU не изолирован аппаратно.

|Бары|TF|Batch median/max ms|Projection median/max ms|Boxes / drawable|Batch → projection JSON estimate KiB|Projection peak RSS MiB|
|---:|---|---:|---:|---:|---:|---:|
|500|minute|8.38/61.81|5.88/38.23|2 / 2|344.2 → 3.0|48.5|
|500|3h|78.60/168.86|31.53/83.74|250 / 82|689.4 → 251.5|54.7|
|1000|minute|2.29/21.76|5.30/24.36|4 / 4|688.4 → 5.1|50.9|
|1000|3h|36.88/42.00|24.01/47.00|499 / 206|1394.9 → 502.1|61.4|
|2000|minute|4.37/29.15|4.26/35.16|6 / 6|1160.8 → 7.1|52.7|
|2000|3h|60.43/61.83|55.11/73.53|999 / 456|2810.3 → 1005.3|62.5|
|3264|minute|4.68/21.77|10.54/28.24|9 / 9|1771.6 → 10.2|53.3|
|3264|3h|90.42/105.23|95.67/131.83|1630 / 505|4479.1 → 1632.8|70.9|
|5000|minute|6.99/28.71|10.89/44.70|14 / 14|2723.8 → 15.3|54.4|
|5000|3h|157.07/246.61|222.02/256.85|2498 / 939|6936.2 → 2506.4|72.1|
|50000|minute|48.79/99.14|125.12/186.76|139 / 139|26318.9 → 143.3|71.4|
|50000|3h|1734.60/2854.27|1321.12/1430.41 (refusal)|— / —|68850.5 → не опубликовано|85.8|

Projection существенно уменьшает **передаваемый результат**, но не гарантирует ускорение времени расчёта: дополнительная строгая проверка входа и агрегирование OHLC могут стоить больше batch time planner. Не вычитаем медианы как точную стоимость ядра.50000×3h превышает4000boxes и отвергается атомарно; elapsed refusal не время успешного расчёта. Планирование и его временные структуры к этому моменту уже выполнены в пределах прежнего preflight ядра. Лимиты не повышались ради бенчмарка. Диагностические значения не стали production caps.

## Ограничения / iPhone

Не сертификат мобильной готовности. Физический iPhone: включить KZ на1m/1h/3h, проверить текущую сессию и≈partial, выключить все окна/вернуть, сменить custom timezone и часы, проверить сохранение после reload, совместные четыре SMC на3264, scroll/zoom/TF changes, отсутствие старых форм после disable. Проверить нагрев, responsiveness, память на повторных сессиях. KZ по умолчанию выключен, production500; не увеличивать cap без нового решения и телефонных измерений.

Цвет и геометрия не означают полноту сессии, авторскую эквивалентность ICT или прибыльность на MOEX. IANA runtime unpinned, первичные часы/NY PM остаются открытыми. Нет новых торговых сигналов, Session High/Low как отдельного индикатора,16.2 или иных ICT моделей. Персональное назначение, Classic Price Action/Profitunity, mobile memory/compact/chunked gate и регламент checkpoint после PR сохраняются.

Итоговые локальные команды:620 pass,0 fail (79 test files); production build, isolated smoke build, diff-check и внутренние ссылки — success. CI конкретного HEAD проверяется после push; локальная приёмка его не заменяет.

## PR131 hardening после e7d3cd5

Только адаптер Kill Zones переиспользует `src/data/candle-close.ts`: intraday duration с ограничением MOEX scheduled close, D/W/M по прежней календарной инфраструктуре. Следующая свеча больше не растягивает OHLC через пропуски/ночь/выходные; она лишь консервативно подтверждает наличие следующего бара. Последний бар по-прежнему исключён. Некорректная/перекрывающаяся граница отклоняется явно. Это существующая общая MOEX модель расписания, **не доказанное фактическое время последней сделки** и не инструментальный календарь всех праздников/клирингов. Сборка свечей и dataVersion рыночного manifest не изменялись.

Сравнивается только ограниченный расчётный вход (включая symbol/TF/tick/dataVersion, нормализованный профиль, OHLCV/closeTime/closed); текущий receipt/asOf и открытый хвост сами по себе не новая ревизия. При совпадении остаются result и pending Worker. Стиль меняет только renderer/статус. Изменённые данные/профиль/контекст перезапускают; отказ разрешает retry. Один очищаемый таймер пересчитывает current→ended на ближайшей известной границе даже без нового бара. Это dedup batch-запросов, не incremental engine.

Адресные регрессии `tests/kill-zone-input.test.ts`: minute gap, ночь/выходные и укороченный3h, D/W/M, неправильная граница/TF, open/closed, unchanged input, OHLC/tick/version/profile revisions, retry и clock deadline. [Целевой Chromium JSONL](kill-zones-chart-hardening-browser.jsonl): отсутствие новых Workers для open-tail/identical/style, append/context recovery и cleanup. Команда: `PLAYWRIGHT_MODULE=/path/to/playwright-core node scripts/check-kill-zone-hardening.cjs` после прежнего isolated Vite smoke build/preview на4264. Синтетический UI harness теперь формирует интервалы внутри поддерживаемой модели MOEX close, не24/7 бары после закрытия. Прежние масштабные бенчмарки и JSONL не повторялись и не переписывались.

Итог этой доработки:625 pass/0 fail,80 test files; build/isolated smoke build/целевой Chromium/diff-check — success. CI нового HEAD проверяется отдельно в PR131. Ограничение: scheduled close существующей MOEX-инфраструктуры не заменяет полноценный инструментальный календарь и метаданные фактической последней сделки; такие данные адаптер не выдумывает.
