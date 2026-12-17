# Архитектура pricesketch

Срез проекта на HEAD `6a16e7c62583710eddb35cf56009f10e1bd3ad1b`, ветка `feat/16-3-3-instruments`. Это состояние checkout; документ не включает возможные коммиты, которых в этой копии нет.

## Структура каталогов

- `src/main.ts` — вход приложения; `src/ui/` — экран графика, тикеры, таймфреймы, меню и панели настроек.
- `src/chart/` — создание графика, отображение, интеграции индикаторов и сканеров.
- `src/data/` — инструменты, MOEX ISS, свечи, агрегация, загрузка, опрос и браузерное кэширование.
- `src/drawings/` — типы, размещение, преобразование координат, фигуры, редактирование, предупреждения и отображение рисунков.
- `src/storage/` — IndexedDB для рисунков, настройки индикаторов, экспорт/импорт резервной копии.
- `src/trading-intelligence/` — расчётные ядра, Web Workers и транспорт алгоритмов; обзор ниже.
- `src/harmonic/` — распознавание гармонических паттернов.
- `scripts/` — сбор и проверка рыночных данных, качество свечей, аудит, мобильные проверки и бенчмарки.
- `public/data/market/` — публикуемые JSON-снимки; `manifest.json` содержит версию данных.
- `tests/` — модульные тесты и фикстуры; `diagnostics/` — отдельная страница диагностики.
- `docs/` — документация, в том числе торговая спецификация и проверочные материалы.

## Хранение в браузере

### LocalStorage

Ключи задаются отдельными экранами; общего слоя миграций для всех предпочтений нет. Неизвестные или повреждённые значения обычно заменяются значениями по умолчанию.

- `replicatw.market.preferences` — тикер, таймфрейм, избранное и, в этом checkout, пользовательский порядок тикеров. Старые записи без `tickerOrder` читаются; неизвестные тикеры отбрасываются.
- `replicatw.drawings.magnet` — магнит рисунка: `off`, `weak`, `strong`.
- `replicatw.indicators.preferences` — объект `{version: 2, volume: boolean}`. При несовпадении версии используется значение по умолчанию и сохраняется текущая схема.
- `replicatw.chart.type` — тип графика.
- `replicatw.drawings.favorites` — избранные инструменты рисования.
- `replicatw.drawing-alerts.fired`, `replicatw.drawing-alerts.cursor`, `replicatw.drawing-alert.*` — состояние срабатывания, курсоры и записи журнала предупреждений.
- `replicatw.drawing-template.<tool>` — быстрый стиль инструмента рисования.
- `pricesketch.analysis-depth.v1` — глубина расчёта с собственным полем `version: 1`.
- `pricesketch.smc.structural-idm.v3` — настройки Structural IDM; `pricesketch.diagnostics.structural-idm.v1` — снимок диагностики.
- `pricesketch.smc.kill-zones` — настройки временных зон.
- `pricesketch.smc.<name>` — настройки подключённых SMC-индикаторов.
- `pricesketch.price-action.v1.<kind>` — настройки Price Action; `pricesketch.profitunity.v1.<family>` — настройки Profitunity.
- `pricesketch.wolfe.settings` — параметры волн Wolfe.
- `pricesketch.elder.oscillator`, `pricesketch.elder.trading-style`, `pricesketch.elder.flat-filter`, `pricesketch.elder.chart-markers` и `pricesketch.elder.*` — режимы, параметры и разметка Elder.
- `pricesketch.gerchik.false-breakout`, `pricesketch.gerchik.*` — настройки уровней/сканера Герчика.
- `replicatw.harmonic.preferences` — предпочтения гармонического сканера.
- `replicatw.github.actions-token`, `replicatw.github.last-dispatch` — токен и время ручного запуска сборки данных через GitHub Actions.

Некоторые настройки используют отдельные ключи на параметр и сериализованные объекты. Версии в суффиксе ключа или поле `version` являются локальными версиями конкретного формата, не единой схемой всего LocalStorage. Резервная копия `pricesketch-backup.json`, формат version 1, содержит рисунки и только `replicatw.market.preferences` с `replicatw.drawings.magnet`; она не экспортирует все настройки приложения.

### IndexedDB

- База `replicatw.drawings`, версия БД 1, object store `by-ticker`, ключ записи — тикер. Запись содержит документ рисунков данного инструмента. При первой установке создаётся store; последующих миграций версии в текущем коде нет.
- База `replicatw.market`, версия БД 1, object store `candles`. Ключ `__dataVersion` хранит версию опубликованных данных. Остальные ключи — строки вида `data/market/<ticker>/<timeframe>`. При несовпадении версии данных хранилище свечей целиком очищается в той же read-write транзакции и записывается новое значение. Схема IndexedDB остаётся version 1; отдельные миграции полей записи не реализованы.

Есть также краткоживущие кэши в памяти, например подтверждённые HTF-страницы Elder (`src/ui/elder-htf-cache.ts`). Они сбрасываются при смене версии данных и не являются постоянным хранилищем.

## Модели данных

### Рисунки

`DrawingPoint` хранит `{time, price}`. `time` — Unix-время свечи в секундах, `price` — числовая цена. Объект рисунка имеет UUID, тип инструмента, одну или несколько точек, стиль (цвет, толщина, dash), `locked` и опциональные подпись, текст аннотации, видимость/оформление, уровни, параметры Эллиотта, продолжение линии и предупреждение. `DrawingDocument` хранит `lines`, `undo` и `redo`; редактирование сохраняет до 50 состояний undo, новое изменение очищает redo. Документы адресуются тикером, поэтому одинаковые рисунки на разных инструментах независимы. Валидация импорта проверяет форму документа и геометрию по числу опорных точек инструмента.

Набор инструментов и типы: `src/drawings/model.ts`; сериализация по тикеру — `src/storage/drawings.ts`; правила проверки резервного файла и импорт/экспорт — `src/storage/backup.ts`.

### Настройки

Настройки тикера/таймфрейма/избранного/порядка — `Preferences` в `src/data/market-storage.ts`. Форматы параметров индикаторов определяются соответствующими integration/settings-модулями; они разнесены по LocalStorage-ключам и обычно имеют собственные значения по умолчанию и проверки диапазонов.

### Свечи и страницы

Свеча `MoexCandle`: `{time, open, high, low, close, volume}`; `time` — целое Unix-время в секундах. Страница `MarketPage` содержит `dataVersion`, `updatedAt`, число страниц, массив свечей и опциональные флаги закрытого рынка, последней минуты и `minuteGridVersion`. Запись браузерного кэша расширена `nextPage`.

Проверка страницы сверяет версию с `data/market/manifest.json`, временную сортировку, конечность OHLCV, число страниц и версию минутной сетки для 5m/15m/30m. Ключ кэша складывается из пути инструмента и TF; смена `dataVersion` очищает старые снимки.

## Время рисунков и координаты графика

Якоря рисунков хранят время свечи, а не постоянный порядковый номер. При проекции `src/drawings/geometry.ts` функция `timeToLogical` переводит время в логическую координату библиотеки графика: между существующими свечами используется интерполяция по фактическому времени двух соседних баров, за пределами истории — шаг TF. Обратное преобразование `logicalToTime` даёт время. Для пропуска данных расстояние между якорями остаётся временным, а измерения свечных интервалов считают логические позиции. Поэтому номер/индекс — временное представление для экрана и расчёта span, а сохранённая привязка — timestamp.

Цена переводится через `priceToCoordinate` и `coordinateToPrice`. Привязка магнита выбирает OHLC ближайшей свечи около логической позиции. Текущие бары и выбранный TF передаются проекции при обновлении.

## Получение и обновление рыночных данных

1. `scripts/fetch-market.ts` берёт каталог `src/data/instruments.ts`, запрашивает MOEX ISS через `src/data/moex.ts` и `scripts/market-moex.ts`. Истории собираются для базовых 1m, 10m, 1h и D; срочные контракты проходят по сериям и датам доступности.
2. Некорректные свечи отбрасываются с причиной через `scripts/candle-quality.ts`. Дубликаты времени сводятся к последнему ответу и сортируются.
3. Производные TF агрегируются локально: 5m/15m/30m из 1m, 3h/4h из 1h, W/M из D (`src/data/aggregate.ts`). Неполные периоды не дополняются искусственными барами.
4. Результат публикуется статическими файлами в `dist/data/market/<ticker>/<TF>/`: страницы по 500 баров и `tail.json` на 16 последних баров. `data-report.json` содержит пропуски качества, неполноту и использование резервных снимков. Резервный перенос проверяет согласованность updatedAt и количества страниц и сначала строит staging-каталог.
5. Клиент `src/ui/market-screen.ts` проверяет manifest, открывает выбранный тикер/TF из IndexedDB либо получает текущий tail/первую страницу, постепенно загружает старые страницы и кэширует подтверждённую историю. При обновлении совмещает свечи по времени, а не по позиции.
6. `src/data/market-polling.ts` опрашивает активный рынок примерно каждые 30 секунд, в ускоренном режиме — 15 секунд, с timeout 10 секунд и backoff до 5 минут после ошибки. Опрос приостанавливается, пока вкладка скрыта. Запросы отменяются при смене выбора.

## Движки и алгоритмы

Ниже перечислены исходные файлы реализованных семейств; `core`, `delta`, `incremental`, transport и worker — отдельные слои алгоритмов, их протоколирования или выполнения, а не повторяющиеся пользовательские индикаторы.

### Индикаторы и графические алгоритмы (`src/chart/`)

- SMA, EMA, RSI, MACD, True Range/ATR: `src/trading-intelligence/math/index.ts`; подключение: `src/chart/indicators.ts`.
- Awesome Oscillator divergence: `src/chart/ao-divergence.ts`.
- Alligator, фракталы и осцилляторы Williams: `src/chart/williams.ts`.
- Волны Wolfe: `src/chart/wolfe-waves.ts`, отрисовка `src/chart/wolfe-overlay.ts`.
- Elder signals: `src/chart/elder-signals.ts`; UI и HTF-история: `src/ui/elder-panel.ts`, `src/ui/elder-history.ts`.
- Гармонические паттерны и сканер: `src/harmonic/patterns.ts`, `src/chart/harmonic-overlay.ts`, `src/ui/harmonic-scanner.ts`.
- Bounce/breakout стратегии: `src/chart/bounce-strategy.ts`, `src/chart/breakout-strategy.ts`; сканер Герчика — `src/chart/gerchik-scanner.ts`, `src/ui/gerchik-levels.ts`.
- Подсчёт волн/разметка Эллиотта и Fibonacci: `src/drawings/elliott.ts`, `src/drawings/fibonacci.ts`.
- Профиль объёма диапазона: `src/drawings/volume-profile.ts`.

### SMC/ICT (`src/trading-intelligence/smc/`)

- Поворотные точки и подтверждение pivot: `pivot-core.ts`, `pivots.ts`, `incremental-pivots.ts`, `pivot-delta.ts`.
- Рыночная структура и BOS/изменения: `structure-core.ts`, `structure.ts`, `structure-changes.ts`, `structure-delta.ts`, `incremental-structure.ts`.
- Ликвидность и равные экстремумы: `liquidity-core.ts`, `liquidity.ts`, `liquidity-index.ts`, `liquidity-options.ts`, `liquidity-types.ts`, `liquidity-changes.ts`, `liquidity-delta.ts`, `incremental-liquidity.ts`.
- Displacement: `displacement.ts`, `displacement-delta.ts`, `incremental-displacement-core.ts`, `incremental-displacement.ts`.
- FVG/iFVG: `fvg-core.ts`, `fvg.ts`, `fvg-delta.ts`, `incremental-fvg.ts`, `ifvg-core.ts`, `ifvg.ts`, `ifvg-delta.ts`, `ifvg-changes.ts`, `incremental-ifvg.ts`.
- BPR: `bpr-core.ts`, `bpr.ts`, `bpr-changes.ts`, `bpr-delta.ts`, `incremental-bpr.ts`.
- Order blocks: `order-block-core.ts`, `order-block.ts`, `order-block-options.ts`, `order-block-types.ts`, `order-block-changes.ts`, `order-block-delta.ts`, `incremental-order-block.ts`.
- Dealing range и premium/discount: `dealing-range-core.ts`, `dealing-range.ts`, `dealing-range-changes.ts`, `dealing-range-delta.ts`, `incremental-dealing-range.ts`.
- Structural IDM: `structural-idm.ts`; проекция на график: `idm-chart-projection.ts`.
- Сопоставление нескольких TF: `multi-timeframe.ts`; экспериментальный SMT — `smt.ts`.
- Общие типы, сборка и bounded-вычисления: `contracts.ts`, `index.ts`, `bounded-business*.ts`, `bounded-staging*.ts`, `bounded-sync*.ts`, `compact-history.ts`, `chart-projection.ts`.

Для тяжёлых или инкрементальных SMC-задач применяются `src/trading-intelligence/workers/` (dispatcher/client/protocol/adapters, capacity и отдельные Worker-файлы). Интеграция настроек и графика — `src/chart/smc-integration.ts`, `smc-view.ts`, `idm-integration.ts`.

### Остальные расчётные семейства

- Price Action patterns: `src/trading-intelligence/price-action/patterns.ts`; transport/worker: `transport.ts`, `worker.ts`; интеграция `src/chart/price-action-integration.ts`.
- Profitunity: `src/trading-intelligence/profitunity/engine.ts`, `profiles.ts`, transport и worker; интеграция `src/chart/profitunity-integration.ts`.
- Kill Zones/time windows и часовые зоны: `src/trading-intelligence/time/kill-zones.ts`, `zoned-clock.ts`, `kill-zone-profiles.ts`, `kill-zone-intervals.ts`, `kill-zone-projection.ts`, `kill-zone-dispatcher.ts`, `kill-zone-worker.ts`, `kill-zone.worker.ts`; UI-интеграция `src/chart/kill-zone-integration.ts`.
- Ограниченные worker-протоколы и транспорт графических расчётов: `src/trading-intelligence/workers/` (включая `chart.worker.ts`, `fvg.worker.ts`, `bounded-client.ts`, `bounded-dispatcher.ts`, `chart-client.ts`, `chart-dispatcher.ts`).
- Наборы диагностики и стресс-нагрузки: `src/trading-intelligence/diagnostics/`.
