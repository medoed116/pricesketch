# SMC Chart Projection v1 — спецификация

Актуализация ёмкости после PR128: [Chart Projection3264](chart-projection-capacity.md). Данные бенчмарков ниже сохраняют исторический контекст исходного PR; текущий chart history cap для четырёх тяжёлых adapters —3264, raw —1000.

Цель: график получает только прежние SmcShape, а не bootstrap/Delta граф вычислителя. Все9 engines формируют detached формы непосредственно из собственных core collections. Snapshot, bounded sync, registry serialization, Compact History и полный clone результата в этом пути не вызываются. Математика и старый bounded API остаются неизменными.

Проекция повторяет действующее отображение: все исторические версии геометрии, зоны, уровни, маркеры, состояния active/end, подписи. Цвета/opacity/active/history/labels остаются на стороне renderer и настройки не мигрируют. Параметры вычислителей передаются и нормализуются прежними contracts. Скрытое усечение запрещено: весь shape payload либо принимается атомарно, либо даётся явный отказ. Shape budgets используют прежние adapter payloadItems/characters; packet и диагностический exception прежние; chart input history актуализирован отдельной политикой3264.

Отдельный transport `smc-chart-v1`: один request in-flight, без очереди; requestId/engineId/epoch/context, строгие envelopes, preflight до clone/state mutation, timeout/error/cancel/terminate и stale protection. Init/reset создают новый epoch, resync повторяет текущую проекцию. Append/advance/updateOpen/updateSnapshot используют прежние incremental операции; на каждом ответе заменяется только плоский набор форм. Это не Delta API вычислений.

Время отображения прежнее: input графика не включает последнюю границу/открытую свечу. ATR-маркер относится к последней свече перед этой границей. Предварительные pivots формируются ядром, их поведение не меняется. Для сравнения старой проекции к input bars добавляется только условная финальная граница; она не участвует в вычислении.

Диагностика отдельно выбирает raw bounded или chart projection, сохраняет counts, нагрузку formations/contacts, calculate/project/RTT/apply, объём форм, heartbeat и cleanup. Сообщённый владельцем iPhone OB2000:285 блоков,52ms расчёт,17ms heartbeat, отказ payload characters — внешний одиночный замер raw path, не наш новый замер.

## Контракт и владение

`engine.chartShapes()` возвращает только новые объекты с примитивными полями: time/end/low/high/text/active/level. Ссылки на core наружу не возвращаются. Pivots читаются повторяемым iterable confirmed→preliminary без concat/snapshot подтверждённой истории. Liquidity сохраняет каждую историческую геометрию, её окончание и sweep-маркеры. DR сохраняет четыре прежние области Discount/Premium/EQ/OTE каждого диапазона. OB передаёт подтверждённые OB/Breakers; кандидаты/evidence прежде не рисовались и в визуальный payload не входят. История ядра не удаляется.

`createSmcChartWorkerClient(adapter)` используется графиком лениво. Предыдущий `createBoundedWorkerClient` и bounded projection/business validators не меняются. В chart protocol нет registry/bootstrap continuity: это атомарная замена всей **геометрии**, не всего графа вычислений. Один in-flight; повторный запрос при pending отклоняется. После transport/validation fault старые формы недоступны, Worker закрывается; для восстановления создаётся новый клиент. Локальный invalid init/reset не меняет клиент. Terminate/dispose удаляют pending/timer/listeners/result/context. Смена символа/таймфрейма дополнительно защищена прежним generation UI.

`shapes()` доступен только ready и копирует только плоские формы для владельца renderer. Обычный Worker не принимает диагностический override из wire. Диагностический entrypoint разрешает только прежние четыре synthetic адаптера и точные2000/3264. Raw input history, packet и payloadItems/characters не повышены; рабочий chart input history теперь3264 для четырёх adapters. Лимит полного bounded-графа не заменяется лимитом геометрии: оба отдельных пути сохраняют собственные проверки.

## Метрики

calculationMs — engine init/update после preflight (или почти ноль для resync); projectionMs — построение форм, их проверка и учёт размера в Worker. RTT включает транспорт и apply, applyMs — валидацию/атомарную публикацию плоского payload на main thread. Worker сам считает JSON-эквивалент геометрии и всего response envelope потоковым счётом, без монолитной строки; JSON не используется для транспорта. Main thread не пересчитывает/не сериализует истории или UTF-8 всех форм. Byte counters являются телеметрией, не криптографической проверкой: клиент отдельно проверяет форму/контекст/лимиты и числовые метрики.

utf8JsonBytes — только формы; messageUtf8JsonBytes/transferJsonBytes — один полный response (metadata + normalized context + формы + метрики). totalTransferJsonBytes суммирует init/append/resync responses, исключая входные OHLC и dispose. Это JSON-эквивалент, **не физический размер structured clone и не RAM**. Все числа/undefined в реальном транспорте передаются structured clone, без JSON round-trip.

## Валидация и воспроизведение

Заморожен прежний `smcShapes` из f6c02a7 в test-only helper. Все9 методов сравниваются по полным упорядоченным формам на каждом малом префиксе, ordinary/formation/sticky и зеркалах. Snapshot/openBoundedSync в тесте прямой проекции заменены бросающими методами. Проверены detached shapes, warmup, предварительные pivots, открытые/задержанные/пакетные свечи, custom Fibonacci/OTE, init/reset/append/advance/updateOpen/updateSnapshot/resync/dispose, локальный отказ параметров без изменения state, envelope/context/time faults, backpressure/timeout/stale и cleanup. Старые mathematical reference/batch тесты не изменены.

Реальные Chromium module Workers всех9 (`?chart-projection=1`), сравнение с замороженной проекцией и отдельный UI smoke проверяют lazy activation, быстрые смены контекста, настройки, calculation window и portrait/landscape320–430. Renderer, сохранение ручной разметки и цвета/opacity/active/history/labels не менялись. Сравнение формы данных не является измерением пиксельного совпадения на физическом iPhone.

```sh
bun run build
bun x vite build --config tests/worker-smoke/vite.config.ts
# preview smoke на4257, production preview на4258, оба base=/pricesketch/
PLAYWRIGHT_MODULE=/path/to/playwright-core node scripts/check-chart-projection.cjs
```

Используются уже установленные Chromium/Playwright, зависимости проекта не добавлены. Скрипт по умолчанию сохраняет новый JSONL в work/. Предыдущий raw check-extended-diagnostics явно выбирает bounded-v1; raw результаты и лимиты не переписаны.

## Фактические результаты

[Первый проход](smc-chart-projection-browser.jsonl) сохранён отдельно от [финального прохода с envelope bytes](smc-chart-projection-browser-final.jsonl). Финальная матрица:16/16 formations/contacts success, loadVerified=true, все cleanup references false/sessionMetadata0; отмена и последующий новый запуск65 — успешно. Новые реальные телефонные замеры не проводились. Во время Chromium-матрицы параллельно выполнялись unit tests, времена облачного CPU не являются нормативом iPhone.

| Адаптер | Свечи | Shapes f/c | response JSON KiB f/c | calc ms f/c | projection ms f/c | heartbeat ms f/c |
|---|---:|---:|---:|---:|---:|---:|
| bpr | 2000 | 546 / 546 | 41.8 / 40.0 | 80.9 / 306.4 | 33.2 / 26.8 | 27.9 / 24.0 |
| bpr | 3264 | 891 / 891 | 68.8 / 65.6 | 81.8 / 384.1 | 32.8 / 34.3 | 20.6 / 32.5 |
| liquidity | 2000 | 1998 / 3317 | 204.5 / 318.1 | 53.0 / 58.5 | 81.9 / 129.6 | 16.3 / 26.5 |
| liquidity | 3264 | 3262 / 5419 | 336.6 / 522.8 | 101.0 / 173.3 | 144.4 / 179.2 | 29.5 / 37.1 |
| dealing-range | 2000 | 7988 / 4996 | 720.3 / 537.8 | 39.5 / 28.7 | 219.4 / 157.5 | 39.1 / 32.8 |
| dealing-range | 3264 | 13044 / 8168 | 1194.6 / 884.5 | 48.6 / 42.9 | 291.7 / 265.4 | 65.5 / 35.1 |
| order-block | 2000 | 285 / 352 | 20.8 / 27.8 | 53.7 / 344.8 | 11.0 / 9.0 | 18.0 / 8.8 |
| order-block | 3264 | 466 / 576 | 33.7 / 45.2 | 60.8 / 821.1 | 16.0 / 14.4 | 7.7 / 26.1 |

f/c: formations/contacts. Большой DR3264 отдаёт13044 формы, heartbeat до65.5ms в этом одиночном облачном прогоне: это сохраняемое ограничение, не основание повышать рабочие лимиты. На момент этих измерений действовали глубина500 по умолчанию и прежние adapter caps; новая chart capacity описана по ссылке выше. Полный mobile memory/compact/chunked initial-sync gate и необходимость физических iPhone-замеров сохраняются.
