# Chart Projection: рабочая ёмкость3264

Спецификация: только Chart Projection BPR/Liquidity/Dealing Range/Order Blocks допускает до3264 входных свечей. Остальные пять chart adapters сохраняют6000. Raw bounded и legacy Worker остаются на прежних1000 для четырёх тяжёлых adapters. Их общая таблица adapterLimits не меняется.

Применение единообразно: окно анализа графика, preflight до structuredClone, серверный init/reset/updateSnapshot и cumulative append. Packet/payloadItems/characters/timeout, bounded validators и запрет скрытого усечения прежние. Default глубины500, сохранённый ключ и версия настройки прежние. Запрос выше3264 ограничивает только расчётное окно с явной подписью, не историю графика и не ручную разметку. В Worker oversized input/cumulative append отклоняется, не усекается.

Расчёт и доставка форм не доказывают плавность совместной отрисовки. Требуются отдельные проверки всех четырёх на настоящем canvas, совместного включения, обновления открытой/закрытой свечи, смены инструмента/таймфрейма, фильтров и настройки глубины. Renderer и математика не меняются. Пользовательские отказы результата остаются явными; возможность расчёта3264 не гарантирует, что любой сценарий уложится в result budgets.

## Предоставленные владельцем телефонные результаты

Физический iPhone,3264 свечи,formations,Chart Projection; все success и cleanup complete:

| Вычислитель | Формы | Время из отчёта ms | Heartbeat ms |
|---|---:|---:|---:|
| Order Blocks |466|60|17|
| BPR |891|54|20|
| Liquidity |3262|51|20|
| Dealing Range |13044|30|26|

Это отчёт владельца, не независимо снятая нами телеметрия. Поле времени60/54/51/30ms в сообщении не уточнено (calculation/init/RTT); оно сохранено как reportedMs. Модель телефона, версия iOS/browser, число повторов, RTT/apply/projection, RSS/heap, canvas frame time и одновременная работа четырёх в отчёте отсутствуют. Heartbeat не является FPS; cleanup complete — не доказательство немедленного освобождения RAM. Числа не обосновывают увеличение raw budgets, других лимитов или общую мобильную сертификацию. [Структурированная запись](chart-projection-phone-reports.jsonl).

## Фактическая проверка реализации

- `bun test`:573 pass,0 fail. Новые тесты проверяют четыре production chart init/append/reset/updateSnapshot на3264, отказ3265 до clone/post и без изменения ready result, повторный resync, raw1000 и прежние packet/result budgets. Математические эталоны не менялись.
- Реальный Chromium, module Workers, Vite preview с `/pricesketch/`, viewport390×844. На настоящем Lightweight Charts canvas отдельно отрисованы891 BPR,3262 Liquidity,13044 DR и466 OB форм из соответствующих formations OHLC. Проверяются реальные fillRect/stroke с индивидуальными цветами, а не только получение Worker payload.
- Затем включены все четыре на одном общем OHLC-ряду OB formations:465 BPR,1864 Liquidity,5588 DR и466 OB форм. Это одна общая серия, поэтому её counts отличаются от отдельных телефонных fixtures. История графика3265 свечей сохраняется; после добавления —3266, расчётное окно остаётся3264. Глубина по умолчанию500; сохранение3264 и reload проверены. Запрос6000 даёт явную подпись лимита3264.
- Открытый хвост не меняет рассчитанные формы; после нового закрытого бара меняется версия расчёта. Быстрые смены OLD/5m→LATEST/15m завершаются новым корректным контекстом всех четырёх. После отключения индикаторов новые расчёты не запускаются.
- [JSONL браузера](chart-capacity-browser.jsonl) содержит10 фаз: четыре одиночных, совместную, open-update, closed-append, смену контекста, reload, capped6000. Полный canvas frame-time/RAM на iPhone в этой проверке не измеряется. Запись вызовов canvas подтверждает путь отрисовки, но не визуальную читаемость13044 наложенных форм.
- Build, isolated smoke build, diff-check и внутренние ссылки проверены. Воспроизведение: `bun x vite build --config tests/worker-smoke/vite.config.ts`, preview этого harness на4261, затем `PLAYWRIGHT_MODULE=/path/to/playwright-core node scripts/check-chart-capacity.cjs`.

Тестовый harness при первом прогоне сам перезаписывал enabled при reload, поэтому начальный smoke остановился на проверке persistence. Исправлена только инициализация fixture: существующие настройки не затираются. Финальный повтор прошёл все10 фаз; неполный промежуточный отчёт не объявляется успешным и оставлен среди work-артефактов.

Перед дальнейшим повышением ёмкости нужны телефонные проверки **совместной** работы, interaction/scroll/zoom, FPS, нагрева и памяти на повторных сессиях. Memory gate и ограничения budgets остаются. Персональное назначение pricesketch, ручная разметка и приоритеты Classic Price Action/Profitunity сохраняются.
