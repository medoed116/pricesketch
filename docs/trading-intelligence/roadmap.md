## Управление видимостью позиции и защита от случайного действия — новый PR

База main `1e03d05` после PR163. В карточке позиции — показ/скрытие и повтор синхронизации в исходном направлении, без создания новой финансовой записи. Используется действующая проекция по ID позиции. Подтверждение удаления (включая отдельный выбор судьбы закрытий и финальное подтверждение) и закрытия объёма из карточки. При отмене запись не выполняется. Для резервной копии в импортёре новых сделок — подсказка о правильном разделе; формат JSON не изменён. Браузерный сценарий расширен проверками отмены, видимости, ID, Undo/Redo и ошибочного импорта; запуск браузера пока не подтверждён. Обязательный CI и приёмка iPhone ожидаются. Реальные финансовые данные не используются.

## Служебный захват свечных паттернов — новый PR

База main `fa39471` (PR162 принят владельцем, плавность в норме). Два инструмента в категории «Инструменты»: захват трёх свечей по центру и OHLC-прямоугольник по двум крайним свечам (1–20). Временный снимок только в памяти, без сети, копирования, экспорта и изменения документа рисунков. Нумерация, точный OHLC, время с UTC-смещением, тикер, TF; последний бар консервативно помечен неподтверждённым. При изменении OHLC требуется повторный захват; при смене контекста снимок сбрасывается. Добавлены тесты точности, диапазонов, неизменности и проекции. CI и реальная мобильная приёмка ещё не подтверждены. Ограничение: при нехватке места на экране выводится просьба уменьшить диапазон. Алгоритмы Price Action и финансовое ядро не менялись.

## PR #162 — визуальный редактор Pin Bar (открыт)

По решению владельца добавлен один бычий пример свечи, три ползунка с синхронными числовыми полями: нос — минимум от тела (250% = 2.5), хвост — максимум от диапазона (10% = .1), зона тела — доля диапазона (30% = .3). Медвежья модель зеркальна. Дополнительный допуск геометрии и фильтр хвост/тело отложены; существующий S/R допуск не изменён. Пример показывает допустимую форму, а не точный шаблон. Сохранённые дроби, ядро и причинность не меняются; изменения вступают в силу только после применения. Добавлены тесты допустимости примера и зеркальности, обновлён существующий браузерный сценарий (ползунок, пресеты, отмена, сохранение и touch targets). CI #144 предыдущей версии прошёл; новый HEAD и мобильная приёмка требуют проверки. Браузерный сценарий пока не запускался.


## Настройки Pin Bar — проценты и пользовательские пресеты

База main `7817012`. Согласованы понятные названия длинной/короткой тени и ввод долей в процентах (10 → 0.1, 30 → 0.3); пресеты мягкий 2/20%/40%, сбалансированный 2.5/10%/30%, строгий 3/5%/25%, pivot соответственно 2/2, 2/2, 3/3. Это пользовательские настройки, не авторская формализация и не оценка доходности. При первом открытии незаданной геометрии предлагается сбалансированный пресет; применение только по кнопке, сохранённые дроби и контракт ядра не меняются. Остальные паттерны, Worker и формулы не изменены. Добавлены адресные тесты конвертации, валидности и сохранения прежнего формата. CI актуального HEAD и мобильная приёмка ещё не подтверждены; до успешного CI не сливать. Проверить выбор пресета, ручное редактирование, отмену, применение и повторное открытие на iPhone.

## PR149 — целостность рыночных данных (открыт, без слияния)

Проверен опубликованный `main` snapshot `dataVersion=3` от `2026-12-18T23:52:32.015Z`: все 198 файлов 18×11 доступны, страницы и tail согласованы. MMH7 сохранён как stale после повтора ISS. В IRUS.P обнаружены 23 H1 интервала с нижними сделками: 20 полностью подтверждаются (19×60 минут, 20×6 свечей 10m), три имеют неполное покрытие и не могут стать полноценным OHLCV. Replay этих опубликованных реальных JSON новой логикой: IRUS.P 1h `3486→3506`, 3h `1238→1242`, 4h `957→960`. Подробная матрица и фактические пропуски: [аудит](market-integrity-audit-pr149.md).

После замечаний ревью исправлен сборщик: частичная пагинация больше не используется как данные; повтор страницы запускает непересекающуюся загрузку диапазонов, а минимальный диапазон с повтором остаётся ошибкой. Пропуск H1 восстанавливается только по полным 60 минутам либо шести 10m барам. Подтверждённые часы могут агрегироваться в 3h/4h; родительский бар с непроверенным часом исключается. Неполная сборка не перезаписывает более полный предыдущий snapshot. Fallback с `dataVersion=3` атомарно переводит снимок в `dataVersion=5`. Изоляция ошибок фоновых котировок портфеля PR148 сохранена.

Регрессии добавлены для partial/zero pagination, неполной минутной полноты, H3/H4 suppression и сохранения целого fallback snapshot (v4→v5). Полный `bun test`: 751 pass/0 fail; production build и isolated Worker smoke build успешны. Chromium на опубликованных данных проверил MMH7/1h→30m, IRUS.P/IRUS 1h, IndexedDB, reload и поздний ответ; targeted портфельный harness подтвердил, что HTTP 503 не меняет статус графика. Реальную сборку ISS блокирует HTTP 503; `CI / test-and-build` должен быть зелёным для актуального PR HEAD перед слиянием. MOEX ISS сейчас HTTP 503, поэтому реальный свежий fetch 18×11 выполнить нельзя; опубликованный snapshot не выдаётся за результат новой сборки. PR #149 остаётся открытым без слияния.

### Контрольная точка полноты контекста PR149 — ревью HEAD `3b86ddf`

Сверены `origin/main` (`03652b8`, после PR148) и PR149 в одинаковом Chromium/Linux окружении. `Graph value mismatch` воспроизводился на обоих HEAD в FVG shape `$.21.time`: worker проектирует `createdAt=1380`, frozen reference ошибочно ожидал `confirmedAt=1440`. Продакшен-проектор уже использует `createdAt`; исправлен только эталон теста, без ослабления сравнения. После коррекции все девять real-browser Worker adapters совпали и на main, и на PR.

Ошибку движения ручной линии тоже сравнили на одинаковых синтетических свечах. Сама проверка координат прошла и на main, и на PR; нестабильный отказ возникал в harness из-за абсолютной точки мыши после изменения chart viewport. Ни финансовая логика, ни операции с рисунками не менялись. На синтетических одинаковых данных drag и запись координат прошли на main и PR; повторный запуск полного Chromium harness на PR снова нестабилен: абсолютная точка мыши (35%×45% viewport) не гарантирует попадание в ручку после изменения масштаба, timeout в строке 492. Ранее полный запуск проходил; требуется стабилизировать координатный ввод harness, не ослабляя проверку. Это не подтверждает регрессию продукта.

Подтверждено происхождение 10m: сборщик запрашивает его отдельным нативным интервалом ISS; минутный агрегатор обрабатывает только `5m/15m/30m`, не перезаписывая `10m`. Добавлены тесты прямого `interval=10` OHLCV из ISS loader и восстановления часа по шести нативным 10m барам при конфликтующей редкой 1m выборке. Неизвестные часы исключаются из их 3h/4h корзин до подачи баров аналитике.

Однократный запрос MOEX ISS вернул HTTP 503; повторов не делали. Поэтому реальный свежий build 18×11 остаётся заблокированным и не подменяется replay опубликованных JSON. На HEAD ревью: `bun test` 752/0, production build успешен, Worker smoke build успешен, `git diff --check` чистый. `check-chart-projection.cjs`: 9 real Worker adapters совпали с frozen projection; диагностические отмена/восстановление и mobile widths прошли. Позиционный browser harness завершился timeout на нестабильной абсолютной координате (см. выше). Новый CI требуется после push; ISS 503.

## Контрольная точка полноты контекста после PR140–147 и реализация согласованного UI

Контрольная точка проведена досрочно по запросу владельца, не ожидая PR149. Исходные локальные изменения документации сохранены в коммите `c2afcb0`; реализация продолжена в локальной `feat/portfolio-ui-refinement` от `c081fd5` (#147). На момент старта целевой ветки не было на origin; создание ветки не требовало переписывания уже сохранённой документации.

Сводка выполненного: PR140 инструментальный каталог/спецификации/экспирация и обработка ограничений рыночных данных; PR141 в доступной истории не обнаружен и фактическое содержание не подтверждено; PR142 детерминированное финансовое ядро, оценки и комиссии; PR143 позиции/журнал, сохранение и синхронизация визуальных проекций; PR144 взаимодействие линии и позиции; PR145 в доступной истории не обнаружен, содержимое PR145 не извлекалось; PR146 сохранение текущей цены линии при автоследовании; PR147 локальный импорт портфеля JSON v1. Точные результаты по PR140 и PR142–147 сохранены в записях ниже и в `position-calculator.md`; статусы не сводятся к «всё объединено».

Назначение портфельного инструмента — наблюдение и учёт, не исполнение. В финансовом ядре заданы net PnL, распределение входной комиссии по частичным закрытиям, snapshot тарифов/спецификаций и баланс `initialDeposit + Σ realized net PnL`; equity дополняет его плавающим чистым PnL. Комиссии не списываются повторно, ГО не вычитается из equity. Локальный импорт валидирует/предпросматривает данные и проходит через ядро и контроллер; хранилища портфеля остаются источником истины, а IndexedDB — восстанавливаемой проекцией линий. Резервная копия сохраняет совместимость, импорт защищён от дубликатов и откатывается при ошибке сохранения. Фиксированные ставки и динамические спецификации имеют ограничения, описанные в спецификации.

Сохраняются прежние экспертные направления Classic Price Action и Bill Williams/Profitunity, исторические checkpoints и JSONL/benchmark, мобильные приоритеты, правила CI актуального HEAD, ограничения ресурсов/индикаторов и deferred для Footprint, Order Flow и исполнения сделок. В этой ветке реализованы независимые 3×3 положения подписи линии с прозрачным фоном и динамическим разрывом, мобильное полноэкранное окно с закреплённой навигацией и safe-area/visual viewport, удаление SL/TP и риск-функций из сценария калькулятора с сохранением совместимости старых записей, кнопка доходности и обновление котировок невыбранных открытых тикеров хвостовыми данными. Доходность использует единый расчёт Equity; ГО не вычитается, комиссии не списываются повторно, недостающая котировка скрывает общий результат, устаревшая отмечается `≈`. Синтетические проверки: `bun test` (итог ниже), TypeScript/production build, Worker smoke build, Chromium harness с реальным графиком и LocalStorage/IndexedDB на четырёх портретных/альбомных размерах; `py_compile` и `git diff --check` успешны. Реальные финансовые данные владельца запрещены в репозитории, fixtures, документации и логах; только вымышленные примеры.

PR #148 открыт без слияния из `feat/portfolio-ui-refinement`. Код реализации на `836599f1caefcbcdc6fc490971775142b36bbc86`: обязательный GitHub `CI / test-and-build` успешно выполнил `bun install --frozen-lockfile`, полный `bun test`, production build и Worker smoke build ([run50352443772](https://github.com/medoed116/pricesketch/actions/runs/50352443772)). Документирующее уточнение ниже — отдельный последующий коммит; его актуальную проверку смотреть на Checks PR #148. Следующая полнота — не позднее PR157 либо после более раннего крупного этапа.

## Согласованный объём UI-текущего PR · реализован локально

Требования приложения реализованы и локально проверены. Полный `bun test`, `npm run build`, `vite build --config tests/worker-smoke/vite.config.ts`, браузерный harness, `py_compile` и `git diff --check` завершились успешно; обязательный CI для кода прошёл на указанном выше HEAD. Chromium проверил 320×568, 430×932, 844×390 и 932×430, реальный график, LocalStorage, IndexedDB и финансовый lifecycle; fixture данные вымышленные. PR #148 открыт без слияния.

## Локальный импорт портфеля · PR #147 открыт, не объединён

От чистой ветки `main` (база `3247f10`, включая PR140–146) создана `feat/local-portfolio-import`. Добавлен локальный JSON v1 импорт с валидацией и предпросмотром; расчёт комиссий идёт через `src/position-engine/`, записи — через финансовый контроллер и проектор IndexedDB. Повторный импорт пропускает занятые и удалённые ID, ошибки сохранения откатывают портфель и рисунки. Реестр инструментов остаётся источником проверенных спецификаций; неизвестные динамические значения вводятся в сделке отдельно. Неизвестное время помечается в preview и списке позиций. Схема и вымышленный пример: [local-portfolio-import.md](local-portfolio-import.md). Персональных данных в diff и fixtures нет.

Проверки реализации PR: `bun test` —735 pass/0 fail; TypeScript + production build и изолированный Worker smoke build успешны; Chromium harness на реальном графике, LocalStorage и IndexedDB прошёл: несколько тикеров, отказ IndexedDB с откатом, повторный импорт, tombstone намеренно удалённой сделки, частичное закрытие и перезапуск. `git diff --check` чистый; тестовые fixture ID отсутствуют в production bundle. PR [#147](https://github.com/medoed116/pricesketch/pull/147) открыт без слияния; GitHub `CI / test-and-build` запускается для актуального PR HEAD.

## Взаимодействие линий данных и позиций · PR #144 объединён

Ветка `fix/position-line-interaction` от актуального `main`. Убраны бейджи количества свечей/длительности/угла; финансовые бейджи оставлены. Перетаскивание и редактор координат связанных линий передают первую точку финансовому контроллеру, он согласованно обновляет openedAtTime, avgEntryPrice, комиссии, закрытые срезы и PnL; вторая точка остаётся визуальной оценкой. Форма позиции не затирает черновой ввод при render и имеет явное применение/отмену. Обычная линия продвигается в portfolio-проекцию с сохранением ID и геометрии; калькулятор принимает дату/время открытия.

Проверки PR: `bun test` —731 pass,0 fail; build, Worker smoke build, Chromium harness на реальном графике/IndexedDB (390×844) и `git diff --check` успешны. Chromium проверяет ввод с задержками и обновлением рынка, сохранение черновика и фокуса полей закрытия, обычную линию без дубликата, перетаскивание первой точки и редактор координат с фактическими значениями линии/позиции/закрытия/комиссии/PnL, запрет входа позже закрытия и восстановление после перезапуска; точные значения находятся в `tests/position-browser-harness-results.json`. PR [#144](https://github.com/medoed116/pricesketch/pull/144) объединён после CI. Приёмка на физическом iPhone остаётся ручной проверкой положения/читаемости бейджей и управления линиями касанием.

## Калькулятор позиций · PR #142 открыт, не объединён

От базы актуального `main` `af0b6e0` создана ветка `feat/position-calculator`. Новое DOM-независимое ядро `src/position-engine/index.ts` и экспорт `src/trading-intelligence/position-calculator.ts` рассчитывают комиссию брокера от номинала и биржевую комиссию за контракт/лот, размер входа, частичные закрытия, оценку открытой позиции, средневзвешенное состояние и корректировку денежного баланса по журналу закрытий. Спецификация и формулы: [position-calculator.md](position-calculator.md); тесты: `tests/position-calculator.test.ts`. Существующие индикаторы, market-data и контракты хранилищ не менялись. Bun1.4.5: `bun test` —698 pass,0 fail; `bun run build` и `bun x vite build --config tests/worker-smoke/vite.config.ts` успешны; `git diff --check` чистый. Адресные тесты калькулятора —6 pass. PR [#142](https://github.com/medoed116/pricesketch/pull/142), первый HEAD `61444c8`: GitHub Actions run [50190632023](https://github.com/medoed116/pricesketch/actions/runs/50190632023), `CI / test-and-build` успешно. Следующий commit только актуализирует эту запись; его CI обязателен до передачи.

Дополнение от базового PR HEAD `81cd241`: структура осталась явной — расчётное ядро `src/position-engine/` без DOM, тесты и фикстуры в `tests/`, спецификация рядом в `docs/trading-intelligence/position-calculator.md`; UI-адаптеры позиции живут отдельно в `src/drawings/`. Линия данных хранит валидируемую связь с активной позицией/закрытым срезом, якорь бейджа; follow вычисляется как проекция кадра по close бара со смещением и не пишет историю на каждый тик. Частичное закрытие меняет активную линию и добавляет заблокированный срез одним действием Undo; функции правки/удаления возвращают дельту для синхронизации журнала. Средние линии считаются отдельно по направлению и скрываются переключателем. Адресные тесты: `tests/position-links.test.ts` —6; полный suite —704 pass,0 fail; production build, isolated Worker smoke build и `git diff --check` успешны. Следующий шаг — проверить GitHub Actions `CI / test-and-build` на новом PR HEAD; PR открыт без слияния. На телефоне проверить положение/читаемость бейджа, закрытие части, касательное управление и переключатель средней цены.

### Review follow-up · единый финансовый источник

Из замечаний PR #142 расчёты номинала, комиссий, PnL/процента, распределения входной комиссии, группирования реализованного результата и дельты баланса сведены к функциям `src/position-engine/`; `info-line` и `position-links` только передают данные и отображают/синхронизируют результаты. База PnL% едина: entryNotional. Позиции сохраняют entry snapshot, закрытые части дополнительно хранят closing snapshot; ядро принимает текущую спецификацию для динамической переоценки и фиксирует параметры исполнения. Добавлены исполнимая безубыточность, явный unknown ГО и `maxLotsByMargin`. Визуальное удаление closed-slice отдельно от финансовой отмены; финансовая отмена возвращает остаток лотов/комиссии и изменяет cash balance, а скрытие сохраняет итог в активной связи. Средняя цена открытых остатков взвешивается по `lots × entryPointValue`; group realized PnL включает полностью закрытые сделки по positionId, закрытые записи агрегируются за O(N). Спецификация: [position-calculator.md](position-calculator.md). Адресные проверки —21 pass; полный suite —713 pass/0 fail; production build, Worker smoke build и diff-check успешны. После push требуется `CI / test-and-build` актуального SHA; PR остаётся открытым и не сливается.

## Дополнение PR139 — начало зон на свече

FVG теперь начинается на `createdAt` (свече образования), а не на `confirmedAt` (закрытии, совпадающем со следующим баром). OB начинается на исходной свече `source.index`, а не на позднем подтверждении. IFVG сохраняет начало на свече формирования инверсии; Breaker — на собственной свече формирования. Это ретроспективная геометрия подтверждённых зон, не более ранняя доступность сигнала. Расчётные события и Worker-протокол не менялись. Адресная регрессия включает разрыв времени между барами; префиксные проверки сравнивают остальную геометрию с замороженным эталоном. PR139 остаётся открытым без слияния; CI нового HEAD фиксируется в PR. На телефоне проверить начало зон при zoom и прокрутке. Следующий этап не начат.

## Визуальная доработка Structural IDM · контрольная точка к PR139

База main после PR138 — `cd4ef46ad10d971acaf6bb1e93a2d076de2fb84a`, исходно чистая. Отдельный PR ветки `fix/idm-labels` без слияния: единые `IDM run`/`IDM sweep`, основной `IDM`, над линией у BOS. Только текст перенесён в верхний pane view; маркеры снятия, линии, палитра, шрифт 10 px и сохранённые настройки прежние. [Спецификация](knowledge/smc-ict/structural-idm.md), [адресные тесты](../../tests/idm-chart.test.ts), [проверка Chromium](../../scripts/check-idm-chart.cjs). Локально: 11 адресных, 681 полный тест без ошибок, `bun run build`, изолированная сборка Worker smoke и Chromium iPhone 13 viewport прошли. Проверены порядок отрисовки и верхний canvas над свечами, pan/zoom, run/sweep, TF/тикер и сохранение настроек. Актуальный HEAD и CI / test-and-build фиксируются в Checks PR после push; локальные результаты CI не заменяют.

Проверка полноты контекста: skills и knowledge доступны; математика, Worker, источники, глубина/default500 и прежние бюджеты сохранены. Состояние после PR130–138 описано ниже: Kill Zones UI, ядро/адаптер SMT (UI отложен), Structural IDM на графике. Авторская эквивалентность ICT, исходные часы Kill Zones, память/FPS и Safari на физическом iPhone остаются открытыми; прежние JSONL и матрицы не переизмерялись. Персональное mobile-first назначение, ручная разметка, приоритеты Classic Price Action/Profitunity и [deferred](deferred.md) сохраняются. Следующая проверка полноты — не позднее PR149. Следующий шаг только приёмка этой визуальной правки; следующие этапы не начаты. На телефоне проверить читаемость над свечами и привязку при pan/pinch.

## 16.3.2.1 · исправление мобильного Structural IDM

База `3f73855` после PR137. Раздельные состояния основного, снятого и неактуального IDM, продолжение наблюдения после замены, явные конфликты границ IRUS. [Матрица 6 × 11 TF, интервалы, проверка на телефоне](knowledge/smc-ict/structural-idm-mobile.md). Локально проверены 678 тестов, production build, сборка Worker harness, Chromium с мобильным viewport и восстановление Worker. Изменение подано отдельным PR; результат CI актуального HEAD фиксируется в GitHub Checks. Следующий шаг — приёмка в Safari на физическом iPhone.

После ревью PR138 принят профиль цветов v3 и раздельный прогрев сегментов. На том же снимке IRUS 10m/1h обработаны 493/491 бара из 499. Подробности в матрице выше.

## Контрольная точка после PR129

База main: `69524721cf7b5e65dfbbd9599744411618d42f45`. Этапы1–15 реализованы по принятому владельцем статусу; незакрытые критерии авторской эквивалентности сохраняются. PR76–129 объединены: номера видны в локальной shallow-истории main. PR129:573 успешных теста.

Владелец подтвердил плавную **совместную** работу BPR/Liquidity/Dealing Range/Order Blocks на физическом iPhone при TF3h и глубине3264: прокрутка, масштабирование и переключение TF без субъективно заметных задержек/зависаний. Это пользовательская качественная проверка, не инструментальная сертификация FPS/RAM. [Числовые одиночные отчёты и их ограничения](chart-projection-capacity.md) сохраняются отдельно; новый отзыв не подменяет отсутствующие memory/FPS измерения.

Chart Projection этих четырёх —3264, Raw Bounded —1000, default глубины —500. Существующие защитные бюджеты, персональное mobile-first назначение, разметка и приоритеты Classic Price Action/Profitunity сохраняются.

## Следующие этапы16–18

- **16 — расширенный ICT:**16.1 Kill Zones;16.2 SMT Divergence;16.3 Inducement;16.4 Power of Three;16.5 Silver Bullet;16.6 Unicorn Model. [Ядро16.1](knowledge/smc-ict/kill-zones-engine.md) принято в PR130; [16.1.2](knowledge/smc-ict/kill-zones-chart.md) добавляет session-range UI; авторские часы пока не подтверждены. [Ядро SMT](knowledge/smc-ict/smt.md) и [адаптер](knowledge/smc-ict/smt-market.md) в main после PR135. UI SMT отложен. [16.3.1 Structural IDM v1](knowledge/smc-ict/structural-idm.md) вынесен в отдельный PR.
- **17 — мультитаймфреймовый анализ:** использовать существующий MTF Engine; не дублировать его и не считать будущую интеграцию уже выполненной.
- **18 — собственная аналитическая система:** только по будущей спецификации владельца, без выдуманных торговых правил.
- [Отложенные направления](deferred.md), открытые источники/валидация и все исторические checkpoints ниже сохраняются. Регламент сохранения контекста: [workflow](development-workflow.md). Проверка к PR139 выполнена выше; следующая — не позднее PR149.

Ниже сохранён первоначальный план/исторический журнал. Его старые формулировки next-stage не заменяют актуальную контрольную точку выше.

## Stage 1 — Knowledge and standards

- Establish the project skill, specialist references, conventions, source register, mathematical and validation standards, and preliminary inventory.
- Keep external-source status honest; verify authoritative sources on the relevant implementation task.
- Preserve this knowledge base as internal project infrastructure.

## Stage 2 — Close the most consequential evidence gaps

1. Verify current MOEX ISS field, timeframe, calendar, and tape semantics from current official documentation and measured snapshots.
2. Obtain the exact Pine source and library contracts for Wolfe Waves, then create same-input comparison fixtures.
3. Compare Elder's screen calculations with actual aggregated higher-timeframe series and determine which rule is intended.
4. Specify level and strength semantics for the Gerchik module against attributable source material.
5. Quantify footprint coverage and trade-side interpretation before making order-flow claims.
6. Add independent formula vectors for base indicators and measure sequential/historical consistency.

## Stage 3 — Shared calculation and replay primitives

After specifications and evidence exist, consider shared typed primitives for:
- bar validation and timeframe metadata;
- warmup/readiness;
- event timestamps and confirmation states;
- deterministic batch/sequential calculations;
- causal replay and configurable execution assumptions;
- stable cache keys tied to symbol, timeframe, config and data version.

Avoid building generic abstractions until multiple real modules need the same contract. Migrate one narrow indicator as a proven example before broad refactoring.

## Stage 4 — Evidence-driven indicator work

For each proposed new indicator:
1. complete a specification and source review;
2. choose category and validation status;
3. implement calculation separately from rendering;
4. compare on deterministic fixtures;
5. test real chart behavior and mobile controls;
6. record remaining evidence and limitations.

## Stage 5 — Statistical strategy validation

Only after signal timing and fill behavior are specified:
- add fees, spread, slippage and roll effects;
- separate strategy samples chronologically;
- report uncertainty and sample selection;
- compare regimes and instruments;
- reserve a holdout for final evaluation.

A better backtest does not make the underlying method profitable; a profitable sample does not establish a correct indicator port.

## Дальнейшая проверка Indicator Engine

Проверить конечность и уникальность временных меток на всех входах, полноценность OHLC-инвариантов, историческую стабильность на каждом префиксе, независимое побарное сравнение с внешними эталонами и контракт подтверждения фракталов и дивергенций. Это задачи последующего аудита, а не результаты текущего исследования.

Для будущей работы с рыночной структурой использовать [SMC/ICT](knowledge/smc-ict/README.md), сначала подтвердив определения и источники.

## Этап 6 — независимое ядро потенциальной ликвидности

На основе проверенных Pivot/ATR/EventTime добавлен [Liquidity Engine](knowledge/smc-ict/liquidity-engine.md): BSL/SSL, EQH/EQL, относительные группы, sweep/run/retest, активации и неизменяемая история. Он остаётся отдельным вычислителем без подключения к UI, стратегиям и рыночному адаптеру. [Проверка этапа](knowledge/smc-ict/liquidity-validation.md) содержит независимые OHLC, причинность, численные границы и воспроизводимый бенчмарк. Приёмка PR требует отдельного аудита до слияния.

Следующие зависимости: [версионированный биржевой календарь и полнота периодов](knowledge/smc-ict/liquidity-deferred.md), Dealing Range с подтверждёнными границами и отдельная спецификация Inducement. До них PDH/PDL, PWH/PWL, Session High/Low и IRL/ERL не реализуются через предположения. Order Block, IFVG, BPR и торговые модели ICT остаются следующими независимыми этапами; наличие Liquidity Engine не разрешает их автоматическое добавление.

### Обязательные проверки перед подключением Liquidity Engine к UI

- Специфицировать и проверить инкрементальный пересчёт: append, изменение открытой свечи, задержанные данные, ревизии, смена tickSize/параметров и полное совпадение истории с batch-эталоном.
- Проверить выполнение через Web Workers: передачу данных/результатов, отмену устаревших заданий, смену инструмента/таймфрейма и детерминированность ID. Не предполагать, что текущий синхронный batch-расчёт подходит главному потоку.
- Измерить потребление памяти и сборку мусора на длинных историях, большом числе живых/перекрывающихся зон, геометрий, активаций и строковых ID; отдельно оценить стоимость передачи/копирования между потоками без удаления необходимой истории.
- Измерить реальную производительность смартфона/PWA: время расчёта, задержку касаний, прокрутку графика и длинные задачи на целевых устройствах. Облачные замеры этапа 6 не заменяют эту проверку.

Это задачи до UI-интеграции. В исправлении идентичности PR82 инкрементальный механизм, Web Workers и интерфейс не реализуются.

## Этап 7 — Order Block Engine

Добавляется отдельное вычислительное [ядро OB/Breaker](knowledge/smc-ict/order-block-engine.md) поверх проверенных structure/displacement/FVG/liquidity. [Независимая проверка](knowledge/smc-ict/order-block-validation.md) включает ручные OHLC, события зависимостей, зеркала, каждый префикс, отдельный простой эталон, идентичность и раздельные замеры prepare/replay/end-to-end с оценкой памяти. До слияния нужен независимый аудит PR.

Mitigation обычного OB реализуется как геометрическая глубина; самостоятельные Mitigation Block, Rejection Block и Propulsion Block остаются [исследованными отложенными контрактами](knowledge/smc-ict/order-blocks.md). Их неоднозначные определения не подменяются эвристикой без отдельной спецификации/приёмки. Авторская эквивалентность по [прочитанным источникам](knowledge/smc-ict/order-block-sources.md) не установлена.

Перед будущим UI-подключением по-прежнему обязательны инкрементальная проверка, Web Workers, память и реальные смартфоны из предыдущего раздела. Этот этап не реализует их, Dealing Range/MTF, IFVG/BPR и торговые модели ICT.

## Подэтап 8.2 — IFVG

Реализован [отдельный наблюдатель и IFVG](knowledge/smc-ict/ifvg-engine.md), включая инверсию после filled, последующий ретест и независимые префиксные тесты. BPR, расширенные источники и комплексные бенчмарки/изолированная память оставлены следующим подэтапам по указанию пользователя. UI, Workers и persistent incremental engine не подключены. [Фактические результаты](knowledge/smc-ict/imbalance-validation.md); draft PR84 не является приёмкой всего этапа8.


## Подэтап 8.3 — BPR

Реализован [строгий нейтральный BPR Engine](knowledge/smc-ict/bpr-engine.md): все допустимые пары одновременно активных противоположных FVG, независимая геометрия и история взаимодействий, сроки, канонический контекст с tickSize, линейный эталон и каждый исторический префикс. Принятые FVG/IFVG не менялись. [Валидация](knowledge/smc-ict/imbalance-validation.md).

Следующий подэтап8.4: комплексные воспроизводимые бенчмарки, раздельная память исходных данных/зависимостей/production/эталона/сериализации в независимых процессах, расширенное содержательное исследование источников. До интеграции с UI остаются обязательными проверки инкрементального пересчёта, Web Workers, памяти и реальной производительности смартфона. Эти механизмы сейчас не реализованы. PR84 остаётся draft для независимого аудита; весь этап8 пока не объявляется завершённым.

## Подэтап8.4 — итоговые измерения и передача на аудит

Завершена запрошенная область: [воспроизводимый benchmark и фактические JSONL](knowledge/smc-ict/benchmark-imbalance.jsonl), изолированные процессы памяти и [содержательное исследование источников](knowledge/smc-ict/imbalance-sources.md). [Полный отчёт с пределами](knowledge/smc-ict/imbalance-validation.md):54 production-замера на500/5000/50000,38 равных полных дифференциальных хешей,16 явно непроведённых сравнений на50000. Подтверждённая повторная работа IFVG при постоянных контактах устранена отдельными фронтами без изменения определений/истории; FVG и BPR не изменялись.

Обычный расчёт50000: FVG53.66мс, IFVG567.17мс, BPR243.48мс. Тяжёлый смешанный IFVG с429734 реальными событиями:72.94с; большие истории и ID остаются существенным ресурсным ограничением. Это не критерий пригодности телефона. Результаты прежних разделов8.2/8.3 являются историей подэтапов, а не текущим перечнем невыполненных работ8.4.

Следующее действие — итоговый независимый аудит существующего PR84 (Ready for review, без слияния). После итоговой приёмки и отдельного задания пользователя: этап9 Dealing Range, Premium/Discount, Equilibrium, OTE. Сейчас этап9 не реализуется. Перед подключением к UI по-прежнему обязательны инкрементальная проверка, Web Workers, память и замеры на реальном смартфоне. Персистентная/инкрементальная архитектура, календарные концепции и новые стратегии сейчас не добавлены.

## Этап9 — Dealing Range

От базы main4c1f21a добавлен независимый [Dealing Range Engine](knowledge/smc-ict/dealing-range-engine.md): два последних подтверждённых swing pivot, явная политика однотипных замен и неоднозначных dual pivot, версии/close-пробой, Premium/Discount/EQ/цены вне диапазона, Fibonacci и проектная OTE. [Ручные проверки и простой benchmark](knowledge/smc-ict/dealing-range-validation.md). Предыдущие вычислители не изменены.

Результат передаётся отдельным PR для независимого аудита, без слияния. MTF, календарная ликвидность, стратегии, Workers и UI в эту реализацию не входят. Перед будущим подключением к UI сохраняются проверки инкрементального пересчёта, памяти и физического смартфона. Наличие OTE не означает готовности торговой модели.

## Этап10 — Multi-Timeframe Engine

Добавлена независимая [синхронизация LTF/HTF](knowledge/smc-ict/multi-timeframe-engine.md) с двумя временными ограничениями, фиксированным decisionAt, snapshot timeline и source provenance. [Ручные проверки/линейный reference/сквозной пример/JSONL](knowledge/smc-ict/multi-timeframe-validation.md). Используются независимые уже сформированные ряды, существующие вычислители не дублируются. Есть missing/known/stale, canonical контексты обеих версий/tickSize, отсутствие lookahead на пакетных данных.

Работа передаётся отдельным PR без слияния. Календарная агрегация/полнота D/W/M, календарная ликвидность, SMT, стратегии, Workers, persistent incremental engine и UI остаются вне этапа. Реальный журнал получения нельзя заменить архивной загрузкой; перед будущей UI-интеграцией необходимы проверки доступности данных, памяти и физического смартфона.

## Подэтап11.1 — Compact History

Добавлен отдельный [storage/transport codec](knowledge/smc-ict/compact-history.md): словарь точных ID-строк, локальные числовые ссылки, таблица объектов/массивов, восстановление alias/undefined/порядка историй. Identity, публичные контракты прежних вычислителей и их математика не изменены. Полный round-trip проверен для FVG/IFVG/BPR/Liquidity/OB/Dealing Range. Малый benchmark500/5000 сохранён в JSONL: compact JSON около24% исходного BPR JSON. Это не доказательство снижения RAM; изолированная RAM не измерена. UI, глобальная замена ID, Workers и инкрементальность не реализованы; PR оставляется для аудита без слияния.

## Подэтап11.2.1 — Incremental FVG

Добавлен [stateful FVG Engine](knowledge/smc-ict/incremental-fvg.md) с общим FvgCore для batch и append-only обработки. Displacement filter подключён в подэтапе11.2.5 через stateful ядро; batch fallback удалён. Очереди/истории/received prefix, immutable snapshots и reset при revision/context сохранены.

## Подэтап11.2.2 — Incremental IFVG

Добавлен [IncrementalIfvgEngine](knowledge/smc-ict/incremental-ifvg.md), общее stateful ядро batch/incremental и последовательный FvgCore. Регистрация новых источников остаётся после обработки текущих IFVG; source observer после filled сохранён. Displacement подключён incremental ядром, batch fallback удалён. Полная материализация результата и safe snapshot-update остаются O(истории)/O(N).

## Подэтап11.2.3 — Incremental BPR

Добавлены [IncrementalBprEngine и общее BPR-ядро](knowledge/smc-ict/incremental-bpr.md). FvgCore сообщает только текущие переходы; displacement подключён incremental ядром без полного пересчёта. Порядок expiry→terminal parents→old BPR→new pairs, snapshots/aliases и explicit reset сохранены.

## Подэтап11.2.4 — Incremental ATR/Displacement

Добавлены отдельные [stateful ATR/Displacement Core](knowledge/smc-ict/incremental-displacement.md) и incremental wrapper с O(1) арифметическим обновлением. Displacement использует previous ATR до обновления текущим TR; seed/Wilder операции совпадают с batch. Ядро подключено к FVG/IFVG/BPR в подэтапе11.2.5. Масштабные замеры, UI и Workers не выполнялись.

## Подэтап11.2.5 — Stateful Displacement для FVG/IFVG/BPR

FVG/IFVG/BPR используют единый DisplacementCore в последовательном append. FVG на i зависит от impulse i−1; текущее событие сохраняется для следующей свечи. Включённый фильтр не запускает полный batch расчёт; прежние batch API, source phase, параметры identity и снимки сохраняются. Prefix/reference проверки для period1/3/14; PR отдельный, без автоматического слияния.

## Подэтап11.2.6.1 — Incremental Pivots

Добавлен [IncrementalPivotEngine](knowledge/smc-ict/incremental-pivots.md): подтверждённые pivots сохраняются, пересчитывается окно нового подтверждения и preliminary tail. Batch pivots и ID сохранены; preliminary видит максимум один доступный бар за closedPrefix. Полные prefix-сравнения, asymmetric/equal/dual/open/delayed/reset проверки. Market Structure/Liquidity/OB, UI, Workers и масштабные бенчмарки не входят.

## Подэтап11.2.6.2 — Incremental Market Structure

Добавлены [Structure Core и IncrementalStructureEngine](knowledge/smc-ict/incremental-structure.md). Batch и incremental используют общую математику; внутренний PivotConfirmationCore передаёт только текущие confirmed pivots. Сохранены activation lifecycle, CHoCH priority, legacy signature, immutable snapshots/aliases и reset/revisions. Полные prefix/original-oracle проверки и малые 500/5000/50000 замеры сохранены в JSONL. До интеграции остаются реальные мобильные замеры и оценка памяти; Liquidity/OB/Dealing Range, UI, Workers и публичный Delta API не подключены.

## Подэтап11.2.6.3 — Incremental Liquidity

Добавлены [Liquidity Core и IncrementalLiquidityEngine](knowledge/smc-ict/incremental-liquidity.md): прежние grouping/geometry/activation/lifecycle и статистика сохранены. Настроенные PivotConfirmationCore передают только новые confirmed pivots; ATR tolerance получает previous ATR от IncrementalAtrCore. Prefix/reference проверки и isolated ordinary/long-lived500/5000/50000 замеры сохранены в JSONL. Snapshot остаётся полной дорогой копией; до UI нужны реальные мобильные проверки и оценка памяти. UI/Workers/публичный Delta API и новые методики не добавлены.

## Подэтап11.2.6.4 — Incremental Dealing Range

Добавлены [DealingRange Core и IncrementalDealingRangeEngine](knowledge/smc-ict/incremental-dealing-range.md). Batch и incremental используют общую логику; только новые confirmed pivots поступают из PivotConfirmationCore. Порядок break→pivots→observe, dual exclusion, replacement/superseded, Fibonacci/OTE и история сохранены. Полные prefix-сверки с frozen main и замеры500/5000/50000 сохранены в JSONL. Snapshot остаётся полной копией; мобильная производительность и память требуют отдельной проверки. UI, Workers, Delta API и новые методики не добавлены.

## Подэтап11.2.6.5 — Incremental Order Blocks & Breakers

Добавлены [OrderBlock Core и IncrementalOrderBlockEngine](knowledge/smc-ict/incremental-order-blocks.md). Structure/PivotConfirmation/Displacement/FVG/Liquidity обновляются последовательно без batch fallback. Сохранены public prepare/replay, evidence causality, lifecycle и snapshots. Полные prefix/reference/statistics проверки и isolated ordinary/sticky500/5000/50000 замеры сохранены в JSONL; все размеры завершены. Sticky сохраняет142 живых блока на50000, а не50000 зон. До UI остаются мобильные замеры и оценка памяти; Workers, Delta API и новые методики не добавлены.

## Подэтап11.3.1.1 — Delta API / FVG

Добавлен [версионированный Delta API v1](knowledge/smc-ict/delta-api.md) для IncrementalFvgEngine: initial snapshot, session/generation/sequence, ограниченный журнал FvgChange и explicit resync. Consumer индексирует ID, применяет только новые зоны/transitions и отклоняет нарушения continuity. Prefix/reference/mutation проверки и500/5000/50000 initial/steady-state замеры сохранены в JSONL. Полные snapshots и история остаются дорогими; меньший payload не доказывает снижения RAM. Только FVG, без Workers/UI и новых торговых правил.

## Обязательный Pre-merge CI

Добавлен workflow `CI / test-and-build`: pull_request opened/synchronize/reopened в main и workflow_dispatch, Ubuntu/Node24/Bun1.4.5, frozen install → test → build. Перед слиянием обязателен успешный результат актуального PR HEAD; новый push требует новой успешной проверки. Отсутствующие/отменённые/pending проверки не подходят. [Настройка required status check владельцем](pre-merge-ci.md) описана отдельно; наличие workflow не включает branch protection автоматически. Pages workflow не изменён.

## Подэтап11.3.1.2 — Delta API / IFVG

[Delta API v1](knowledge/smc-ict/delta-api.md) расширен на IFVG: общая session/journal/continuity инфраструктура сохраняет контракт FVG, typed callbacks передают новые sourceFvgs/observations/candidates/zones и append transitions/history. ID-индексы consumer обеспечивают атомарный preflight, reset/resync/context hardening и mutation isolation. Полные prefix/reference проверки и ordinary/constant-contact500/5000/50000 initial/steady-state JSONL сохранены. Initial sync остаётся большим; constant-contact steady-state пакеты пусты и это явно отмечено. BPR, UI, Workers и новые методики не добавлены. Перед слиянием обязателен успешный CI актуального PR HEAD.

## Подэтап11.3.1.3 — Delta API / BPR

[Delta API v1](knowledge/smc-ict/delta-api.md) расширен на BPR через общую session/journal/continuity инфраструктуру. Зона передаётся без history, каждое новое событие — один раз с глобальным и локальным offsets; consumer восстанавливает events/history aliases и проверяет parent/pair/activation links до мутации. Prefix/reference/JSON/alias проверки и ordinary500/5000/50000, many-bpr500/5000 замеры сохранены в JSONL; ресурсных пропусков нет. Initial sync остаётся большим. Другие вычислители, UI, Workers и новые методики не добавлены. Перед слиянием обязателен CI актуального HEAD.

## Подэтап11.3.1.4 — Delta API / ATR & Displacement

[Delta API v1](knowledge/smc-ict/delta-api.md) подключён к IncrementalDisplacementEngine через прирост массивов ATR/impulses. Общие session/journal/continuity, typed offsets, атомарный consumer, время/index/ID и точный previous-ATR baseline сохранены. Prefix проверки с batch atr/displacement,500/5000/50000 initial/steady-state JSONL и непустые workloads выполнены. Математика и другие вычислители не менялись; UI/Workers не добавлены. Перед слиянием обязателен CI актуального HEAD.

## Подэтап11.3.1.5 — Delta API / Pivots

[Delta API v1](knowledge/smc-ict/delta-api.md) подключён к IncrementalPivotEngine: append confirmed с offsets и preliminary replacement только при изменении содержимого. Журнал учитывает вес всего хвоста; consumer проверяет canonical IDs/options, порядок и времена без обхода confirmed history. Сохраняются undefined-поля, dual high→low и переход preliminary→confirmed. Prefix/batch/JSON проверки и500/5000/50000 initial/steady-state JSONL выполнены с непустыми confirmed/tail изменениями. Математика и PivotConfirmationCore не менялись; другие вычислители, UI и Workers не добавлены. Перед слиянием обязателен CI актуального HEAD.

## Подэтап11.3.1.6 — Delta API / Market Structure

[Delta API v1](knowledge/smc-ict/delta-api.md) подключён к IncrementalStructureEngine: новые pivots/активации передаются один раз, events/states append используют offsets и ID-ссылки. Consumer атомарно проверяет canonical IDs, references/activation/causality и восстанавливает alias identity/undefined/summary из последнего state. Prefix/batch/frozen reference проверки и500/5000/50000 initial/steady-state JSONL с непустыми events/states выполнены. Математика/фазы и прежние API сохранены; дополнительная память реестров и большой initial sync явно описаны. Другие вычислители, UI/Workers не подключены. Перед слиянием обязателен CI актуального HEAD.


## Подэтап11.3.1.7 — Delta API / Liquidity

[Delta API v1](knowledge/smc-ict/delta-api.md) подключён к IncrementalLiquidityEngine: pivot registry, новые зоны, append geometry/activation и однократные events. ID-индексы consumer восстанавливают addedPivots/history aliases, проверяют canonical links/revisions/memberCount/activation/causality до атомарного commit. Взвешенный journal учитывает вложенные pivot-ссылки до копирования. Прежние формулы, previous ATR baseline, порядок фаз, статистика и API сохранены. Полные prefix/batch/reference проверки и ordinary/long-lived500/5000/50000 initial/steady-state JSONL выполнены с непустыми изменениями и без ресурсных пропусков. Initial payload до972МБ остаётся дорогим; RAM и смартфон не измерялись, до UI они требуют отдельной проверки. UI/Workers и другие вычислители не изменены. Перед слиянием обязателен успешный CI актуального PR HEAD.


## Подэтап11.3.1.8 — Delta API / Dealing Range & OTE

[Delta API v1](knowledge/smc-ict/delta-api.md) подключён к IncrementalDealingRangeEngine: confirmed pivots, ranges без history и единые events/observations/exclusions с offsets. Атомарный consumer сохраняет history aliases, последние опоры/active lifecycle, проверяет canonical pair/activation ID, геометрию/EQ/Fibonacci/OTE, классификацию и exclusions refs без OHLC replay. Порядок break→replacement→observation и два observations одного бара сохранены. Weighted journal учитывает Fibonacci/pivotIds до копирования. Prefix/batch/frozen reference проверки и500/5000/50000 initial/steady-state JSONL с непустыми изменениями выполнены без ресурсных пропусков. Математика, ID и прежние API сохранены; UI/Workers и другие вычислители не менялись. Перед слиянием обязателен CI актуального HEAD.

**Обязательный gate до мобильного UI:** isolated и реальные мобильные замеры RAM/пиков initial sync; проверка compact round-trip и aliases; проектирование/валидация bounded chunked initial sync с атомарной публикацией и continuity. Включить Liquidity initial JSON972478084 байта (~972МБ) и Dealing Range ~255МБ в стресс-приёмку. Эти проверки ещё не выполнены; compact/chunked транспорт здесь не реализован, текущий монолитный initial sync не сертифицирован для больших мобильных историй.

## Подэтап11.3.1.9 — Delta API / Order Blocks & Breakers

[Delta API v1](knowledge/smc-ict/delta-api.md) расширен на IncrementalOrderBlockEngine: typed create/append, offsets и реестр фактической identity evidence/source объектов, включая undefined/отсутствующие поля. Атомарный consumer сохраняет history/events aliases и проверяет candidate→OB→invalidation→breaker candidate→breaker, запрещая chained breakers. Формулы, ID, stats и dependency streams сохранены. Prefix/batch/reference/alias проверки и ordinary/sticky-contact500/5000/50000 JSONL выполнены; пустые sticky steady-state updates явно отделены от непустой formation-пробы.

Все9 Delta-адаптеров реализованы; готовность UI не заявляется. Обязательны отдельные mobile RAM/peak/compact/chunked initial-sync проверки, включая Liquidity JSON972МБ. Chunked bootstrap, UI и Workers не реализованы. Перед слиянием обязателен успешный CI актуального HEAD.

## Подэтап11.3.2.1 — Worker Foundation / FVG pilot

Добавлены [Worker Protocol v1, dispatcher/client и FVG browser entrypoint](knowledge/smc-ict/worker-protocol.md). Один in-flight, explicit backpressure/resync, structured errors, epoch/identity, timeout/termination cleanup; защитные limits6000/512/20000. Реальный Chromium smoke выполнен в отдельном Vite build/preview с /pricesketch/ base,500/5000 browser JSONL сохранён. Simulated fault/prefix тесты отделены от browser init/append smoke. Остальные8 адаптеров и production UI не подключены. Обязательный mobile RAM/compact/chunked initial-sync gate сохранён; готовность мобильного UI не заявляется. Перед слиянием обязателен CI актуального HEAD.

PR108 hardening: expected response kinds, fresh/same-session/context checks до mutation, явные состояния и запрет snapshot вне ready, cleanup consumer/session/pending/listeners. Malformed dispatcher envelope возвращает structured error. CI проверяет isolated smoke build; реальный Chromium smoke повторён локально и отделён от simulated fault tests. Мобильный memory/compact/chunked gate остаётся обязательным.

## Назначение проекта и приоритет после11.5

pricesketch — персональный mobile-first инструмент технического анализа и мониторинга цены для владельца. Приоритеты: быстрый график и ручная разметка; линии/каналы/поддержка/сопротивление/уровни; структура/ликвидность/SMC/ICT; индикаторы с проверенной математикой; MTF; сохранение настроек и разметки. После11.5 приоритет — интеграция аналитики в график, ручная разметка и мобильное удобство. Отдельное направление — собственный индикатор/авторская аналитическая система по будущей спецификации владельца, без придуманных торговых правил. [Отложено](deferred.md): Footprint, Order Flow, брокерская интеграция, заявки, автоматическая торговля, роботы, backtesting; возвращаться только по отдельному решению владельца, не удалять навсегда.

## Подэтап11.3.2.2 — IFVG/BPR Workers

Общая инфраструктура SmcWorkerClient/dispatcher расширена descriptors IFVG/BPR, FvgWorkerClient совместим. Нормализованные options/context и Delta consumers переиспользуют принятые вычислители. Защитные payload node/character budgets и отдельный BPR history limit1000 исключают большие snapshots; ресурсные пропуски честно отражаются в browser JSONL. Реальный Vite/Chromium smoke и simulated fault/prefix/reference тесты разделены. Остальные6 адаптеров и production UI не подключены. Обязательный CI smoke build и mobile memory/compact/chunked initial-sync gate сохранены.

## Подэтап11.3.2.3 — ATR/Displacement и Pivots Workers

Добавлены два descriptors в общую Worker инфраструктуру: прежние displacementParameters/defaultDisplacement и pivotParameters обеспечивают atomic local preflight; Delta consumers сохраняют ATR baseline/warmup и confirmed/preliminary pivots, включая dual high→low и undefined. Новые бюджеты6000 history/512 packet/20000 payload objects/8M characters. CI smoke build сохранён; реальный Chromium smoke выполнен для всех5 адаптеров с прежними IFVG/BPR budget skips. Остальные4 адаптера и production UI не подключены. Обязательный mobile memory/compact/chunked initial-sync gate сохраняется.

## Приоритетная база знаний: Classic Price Action и Profitunity

Два самостоятельных приоритетных направления: **Classic Price Action Expert** (Pin Bar, Inside Bar, Outside Bar, Railroad Tracks, Reversal Bar, Engulfing, ложные пробои, комбинации в контексте тренда/поддержки/сопротивления/уровней) и **Bill Williams / Profitunity Expert** (Bullish/Bearish Divergent Bar, ангуляция, три мудреца, фрактальные пробои, Alligator, AO, AC, пять измерений рынка). [План исследований](priority-experts.md): отдельные первоисточники/версии, формальные OHLC-условия, причинность, ручные примеры. Авторские определения не смешивать с общими свечными моделями, пороги не выдумывать. Это планирование, не реализация; в deferred.md направления не переносить. Персональное mobile-first назначение и приоритет графика/разметки после11.5 сохраняются.

## Подэтап11.3.2.4 — Structure / Liquidity Workers

Общие typed adapters расширены на Structure/Liquidity с atomic pivot/structure/liquidity preflight и tick-products, legacy numeric semantics, нормализованным nested context, принятыми Delta consumers и graph aliases. Новые бюджеты: Structure6000/256/20000/4M characters, Liquidity1000/128/20000/4M. Prefix/batch/frozen reference и fault/recovery тесты выполнены. Реальный Chromium smoke всех7 адаптеров и JSONL сохранены: новые500 успешны; Structure5000 character skip и Liquidity5000 history skip, меньшие65 smoke отдельно. Лимиты ради benchmark не повышались. Остальные2 адаптера и UI не подключены, математика не менялась. Обязательные mobile RAM/compact/chunked initial-sync gate (включая Liquidity972МБ), персональное назначение и приоритетные Price Action/Profitunity направления сохраняются. Перед слиянием обязателен CI актуального HEAD.

## Подэтап11.3.2.5 — последние2 Worker adapters

Добавлены Dealing Range/Order Blocks с typed contracts, atomic normalization/context validation, Delta consumers и graph aliases. [Сводка всех9 контрактов/лимитов/проверок](knowledge/smc-ict/worker-protocol.md) обновлена. Новые H1000/P128/C4M; N20000 DR, N40000 OB. Реальный Chromium smoke всех9 выполнен: новые65/500 успешны и равны batch,5000 — history skips. Лимиты не повышались. Сохранены все прежние hardening tests и CI isolated smoke build.

Worker слой всех9 адаптеров не означает готовности UI: mobile memory/compact/chunked initial-sync gate включает Liquidity972МБ, DR255МБ и OB285МБ initial JSON на50k. Production UI/новые торговые правила не добавлены; математические engines не менялись. Персональное назначение и приоритеты Classic Price Action/Profitunity сохраняются. Перед слиянием обязателен CI актуального HEAD.

## Подэтап11.4.1 — Memory & Initial Sync Audit

[Аудит владения, памяти и initial sync](knowledge/smc-ict/memory-audit.md) и [фактические JSONL](knowledge/smc-ict/benchmark-memory.jsonl): все9 adapters500/5000, raw/compact и repeated reset/resync/dispose, отдельные процессы с RSS/time guard. Четыре тяжёлых случая остановлены по памяти; Worker-budget refusals и50k skips отмечены явно. Raw ordinary50k выполнены только для Displacement/Pivots. Compact v1 сохраняет граф, но не универсально уменьшает payload и не доказывает уменьшения RAM. Закрытые handles, registry и session UUID требуют управления lifetime. Production math/API/UI/limits не изменены.

План11.4.2–11.4.5: bounded producer chunks → staging consumer с atomic publication → Worker continuity/backpressure/cancel/failure cleanup → реальная mobile memory/latency приёмка. До реализации определить per-chunk/total budgets, frozen checkpoint и bounded bootstrap journal. Обязательные targets Liquidity972МБ, DR255МБ и OB285МБ сохраняются; нынешний аудит не сертифицирует большие мобильные истории. Персональное назначение pricesketch, приоритет ручной разметки/графика после11.5 и самостоятельные Classic Price Action/Profitunity направления сохранены. Перед слиянием обязателен CI актуального HEAD.

## Подэтап11.4.2.1 — Bounded Initial Sync Producer

[Opt-in producer v1](knowledge/smc-ict/bounded-sync.md) для FVG/Liquidity обходит live histories/registries лениво, без полного snapshot/synchronize/pack. Frozen checkpoint инвалидируется до engine mutation; один outstanding chunk/ACK, scoped node refs, incremental hash, per-chunk/total budgets и cleanup закрытых handles. Test-only assembler сверяет старый Delta graph/aliases. [Фактический JSONL](knowledge/smc-ict/benchmark-bounded-sync.jsonl):500/5000 и безопасная50k FVG-проба; cumulative refusals/50k skips явно отделены от полных round-trip. Record traversal медленнее raw sync, Compact/producer RAM-выигрыш не универсален.

Следующий этап — production staging consumer с atomic publication; transport и Worker API не подключены/не изменены. Текущие Worker limits, mobile gate Liquidity972МБ/DR255МБ/OB285МБ, персональное mobile-first назначение pricesketch и приоритеты Classic Price Action/Profitunity сохранены. Мобильная готовность не заявляется. Перед слиянием обязателен CI актуального HEAD.

## Подэтап11.4.2.2 — bounded producers всех9 адаптеров

[Сводная таблица и OB bootstrap version](knowledge/smc-ict/bounded-sync.md) расширяют producer на IFVG/BPR/Displacement/Pivots/Structure/Dealing Range/Order Blocks. Общие hardening/budgets PR114 сохранены; lazy histories/registries, checkpoint invalidation, aliases, cleanup и typed adapter contracts проверяются отдельно от математики. OB order-block-graph-v1 избегает полного промежуточного fields registry; совместимость — точный decoded result/alias graph, не равенство локальных registry numbers. [Новый JSONL](knowledge/smc-ict/benchmark-bounded-sync-all.jsonl) отделяет raw/producer/assembler, refusals и ресурсные пропуски. Следующий этап — production staging consumer; Worker transport/UI не подключены. Сохраняются mobile gate и персональные приоритеты Classic Price Action/Profitunity. Перед слиянием обязателен успешный CI актуального HEAD.

## Подэтап11.4.3.1 — Bounded Staging Consumer

[Production opt-in staging](knowledge/smc-ict/bounded-staging.md) для всех9 projections: независимый пересчёт cost/totals/hash/slots, preflight до allocations, reachable graph/depth, immutable atomic commit и explicit last-known/faulted ownership. FVG/Liquidity проходят pilot business checks; остальные7 отмечены structural-only до11.4.3.2. OB order-block-graph-v1 не получает ложной legacy registry continuity: нужен explicit identity bridge либо согласованный legacy resync. [Отдельный JSONL](knowledge/smc-ict/benchmark-bounded-staging.jsonl) разделяет raw/staging/old+staging, validation/commit, verification и budget refusals. Worker transport/UI/математика не менялись. Сохраняются mobile memory gate972/255/285МБ, персональное назначение pricesketch и Classic Price Action/Profitunity. Перед слиянием обязателен CI актуального HEAD.

## Подэтап11.4.3.2 — All Business Validators

[Все9 bounded projections](knowledge/smc-ict/bounded-all-business.md) проходят business validation перед atomic publication: Delta validators переиспользованы без полной копии staging graph. Dense collections, geometry/IDs/chronology/lifecycle/aliases проверяются resealed fault matrix и prefix/reference тестами. [Изолированный JSONL](knowledge/smc-ict/benchmark-bounded-all-business.jsonl) сохраняет raw/staging/old+staging измерения и честные refusals. OB graph-v1 пока требует legacy resync; identity bridge и проверка последующих registry references — следующий этап. Worker transport/UI/математика/лимиты не менялись. Mobile memory gate972/255/285МБ, персональное назначение и приоритеты Classic Price Action/Profitunity сохранены. Перед слиянием обязателен CI актуального HEAD.

## Подэтап11.4.4 — Worker Integration

[Opt-in bounded Worker transport всех9](knowledge/smc-ict/worker-bounded-sync.md): lazy chunk/ACK, independent staging validation, exclusive handoff, atomic ready publication и bootstrap→live Delta continuity. OB postorder object-identity bridge сохраняет distinct same-ID objects и legacy registry refs; математика и старые API не менялись. Overflow/cancel/reset/resync/timeout/dispose очищают временные графы/journals; metadata ограничена последним checkpoint. Browser Chromium base /pricesketch/ проверен отдельно от simulated memory measurements; JSONL содержит реальные refusals/skips, limits не повышены. Следующий этап — мобильная memory/latency приёмка и возможная compact оптимизация, без заявления готовности UI. Gate Liquidity972МБ/DR255МБ/OB285МБ, персональный mobile-first фокус и Classic Price Action/Profitunity сохранены. CI актуального HEAD обязателен перед слиянием.

## 11.4.5 — Final Acceptance

[Заключительный отчёт](knowledge/smc-ict/final-acceptance.md): input limits до structuredClone, resync watermark последнего принятого Delta, меньшие chunks и один validation replay, все9 correctness/continuity/aliases/cancellation/cleanup. Raw/compact/bounded Chromium JSONL и отдельные memory/refusal данные сохранены. Без повышения budgets, изменения математики, legacy API, настроек и разметки. Отдельная on-demand страница `/pricesketch/diagnostics/` позволяет владельцу выполнить и скопировать замеры на телефоне; автоматически ничего не запускает.

Инфраструктурная приёмка выполнена с явными ограничениями: физический телефон, длительный soak, точная Worker RAM и большие histories не подтверждены; gate972/255/285МБ не закрыт. Нельзя объявлять мобильную готовность по cloud Chromium. Новых подэтапов этим PR не создаётся; персональные приоритеты графика/ручной разметки после11.5 и самостоятельные Classic Price Action/Profitunity сохранены. Перед слиянием — успешный CI актуального HEAD; автоматическое слияние запрещено.


## Classic Price Action — персональный график

[Семь семейств](knowledge/classic-price-action.md): Pin Bar, Inside/Outside, Рельсы, Reversal Bar, Engulfing и односвечные ложные пробои подтверждённых S/R. Чистое ядро, прежние Pivot/Structure контракты, previous-bar context, отдельный bounded module Worker с lazy activation; включение/цвета/подписи/история/параметры сохраняются отдельно. Авторские объяснения и проектные правила разделены; неизвестные численные пороги Pin/Рельс требуют явного ввода владельца. Не является Profitunity, сигналом заявки или статистически проверенной стратегией.

[Приёмка](knowledge/classic-price-action-validation.md): ручные OHLC, зеркала/префиксы/задержки, Chromium Worker и 320–430px portrait/landscape. Рабочий предел PA 5000 баров и отдельный бюджет результата: отказ без усечения; прежние SMC budgets не меняются. Физический телефон не измерен, обязательный mobile memory/compact/chunked initial-sync gate остаётся (Liquidity972МБ, DR255МБ, OB285МБ на50k). Персональное назначение pricesketch, ручная разметка и приоритет Profitunity сохранены. Перед слиянием — успешный CI актуального HEAD, автоматическое слияние запрещено.


## Bill Williams / Profitunity — исследовательский профиль

[Источники и правила](knowledge/profitunity.md), [валидация](knowledge/profitunity-validation.md): существующие Alligator/AO/AC/Fractals переиспользованы, closed-prefix causality, Divergent Bar, современная distance-angulation2021, явно вторичная реконструкция I/II/III, fractal breakouts, AO/AC, зона и наблюдение пяти измерений. Отдельная группа стратегий, собственные настройки и bounded lazy Worker; существующие индикаторы/разметка не меняются.

**Открытый критерий:** полные первичные главы TC1/NTD/TC2 недоступны; пользователь не располагает ими. Исходная угловая модель TC2 и Balance Line entry не реализованы через догадки. Проект не объявляет этап полной авторской интеграции завершённым; PR остаётся draft. Современный HSC не равнозначен книгам, Five Magic Bullets не Five Dimensions. Дальнейшая первичная сверка остаётся в этом приоритетном направлении, не в deferred.md. Classic Price Action и персональное mobile-first назначение сохранены; прежний mobile memory gate972/255/285МБ остаётся. Перед слиянием — успешный CI актуального HEAD и решение владельца.


### PR124 — разделение профилей v2

[Текущая спецификация](knowledge/profitunity.md), [регрессии](knowledge/profitunity-profiles-validation.md). Прочитан полный текст MQL5/139 через reader после прямого403. TC2004/NTD1998/Profitunity2021 разделены в API, ID и меню. Появление I отдельно от последующего пробоя; II/III ссылаются на оба события. Зоны требуют двух цветов+направленного close, предел6/8; Balance Line по MQL5 — эксперимент с обязательной глубиной поиска, prior closed zone и известной на open Teeth. Непрогретые/flat цвета не подменяются gray. Сам автор статьи не определил глубину по книге; первичная сверка и неизвестные Balance/angle/HSC варианты открыты. Старый отчёт/JSONL относится к d001729/v1. Mobile memory gate и персональные приоритеты сохранены. Доработка в прежнем PR124, без нового PR и без слияния; нужен CI текущего HEAD.

## Author Strategies — текущий аудит и интеграция

[Спецификация, источники и открытые авторские критерии](author-strategies/audit.md) · [Проверки](author-strategies/validation.md).

Исправлены реальный HTF экран Элдера, общая EMA/FI/Impulse математика, временная доступность Wolfe/Harmonic, EPA1–4 и прозрачность эвристик Герчика. Расширены существующие настройки и harmonic templates; без дублирования старых вычислителей. Закрытые первоисточники, точная rzigzag-проверка и реальное мобильное испытание остаются открытыми. Персональное назначение, ручная разметка, Classic Price Action и Profitunity остаются приоритетами; торговая автоматизация не добавляется.

## Глубина расчёта после проверки на iPhone

История графика отделена от ограниченного анализа SMC/PA/Profitunity: сохраняемая глубина500 по умолчанию, явные effective caps и диапазон, прогрев внутри окна, без удаления истории/разметки и без повышения Worker budgets. [Контракт, проверки и управляемый сбор iPhone-замеров](calculation-depth.md). Перед любым повышением прежних engine limits нужны реальные отчёты устройства; Chromium не является мобильной сертификацией. Персональное назначение, Price Action и Profitunity остаются приоритетами.

### Расширенная диагностика2000/3264

[Диагностический профиль](extended-diagnostics.md) разрешает только BPR/Liquidity/Dealing Range/Order Blocks и синтетические initial sync на2000/3264. Production capacity, настройки глубины графика и все result/chunk budgets остаются прежними. Нагруженные formations/contacts проверяются по фактическим подтверждённым объектам; отказ транспорта не считается успешной публикацией. Владелец сообщил об успешном OB1000 на физическом iPhone (init65ms, heartbeat14ms); новые размеры требуют отдельных телефонных измерений. Memory/compact/chunked mobile gate, персональное назначение и приоритеты Classic Price Action/Profitunity сохраняются.

### SMC Chart Projection

[Визуальный Worker-путь](smc-chart-projection.md) всех9 engines отдаёт только прежние SmcShape прямо из core, без snapshot/clone/full registry передачи. Старый bounded API и его business/budget checks не ослаблены; production limits прежние. Диагностика позволяет сравнить raw bounded и chart projection;2000/3264 formations/contacts доставлены в Chromium без усечения, JSONL сохранён. Требуются физические iPhone measurements геометрии/памяти/heartbeat; mobile memory gate сохраняется. Персональное назначение, ручная разметка и приоритеты Classic Price Action/Profitunity не меняются.

### Рабочая ёмкость Chart Projection3264

[После предоставленных iPhone-отчётов](chart-projection-capacity.md) только BPR/Liquidity/Dealing Range/Order Blocks в Chart Projection получают рабочую ёмкость3264. Raw bounded1000, default500, сохранение глубины, result budgets и память/cleanup gate прежние. Сообщённые телефонные время/heartbeat не подтверждают FPS/RAM или совместную нагрузку. Персональное назначение и приоритеты Classic Price Action/Profitunity сохраняются.

### Контрольная точка16.1 — вычислительное ядро для независимого аудита

Ветка `codex/ict-kill-zones`, база после PR129: `69524721cf7b5e65dfbbd9599744411618d42f45`. Новое `src/trading-intelligence/time/`: IANA/DST resolver, versioned custom/experimental profiles, scheduled windows и closed-prefix observations. [Валидация](knowledge/smc-ict/kill-zones-validation.md):598 pass, build/smoke success;500/5000/50000 в отдельных процессах, JSONL. [Исследование](knowledge/smc-ict/kill-zones-sources.md) не подтверждает авторские часы/DST ICT; NY PM preset и MOEX торговая применимость остаются открытыми. [PR130](https://github.com/medoed116/pricesketch/pull/130) объединён squash `1842a81e7259683f7e92647a5c7ea73dd909dd84` после разрешения владельца и зелёного CI; код ядра сохранён в `bc293ec274bcc301f1755716c9a7ce469ffa4b4d`, production UI не подключён. Актуальный HEAD/CI — в PR; success старого SHA не заменяет новый. Аудит16.1/16.1.1 принят,609pass baseline; следующий выполненный шаг16.1.2 описан ниже.16.2 только по отдельному заданию.

### 16.1.1 — hardening существующего PR130

[Подтверждённые ошибки и новые измерения](knowledge/smc-ict/kill-zones-hardening.md): нерелевантные DST failures/skip, historical civil-date rollback, Gregorian edges и canonical milliseconds. Interval join/точные ограниченные caches сохраняют schema/identity и полные observations. Введён preflight только time engine; SMC/Worker/Chart/UI/production limits не меняются. Benchmark pairs сравнивают полные hashes; unsafe legacy runs явно skipped. Авторские часы ICT, runtime tzdb и MOEX открыты; следующий шаг — независимый аудит16.1, не16.2. [PR130](https://github.com/medoed116/pricesketch/pull/130) принят и объединён1842a81 по отдельному разрешению владельца;609pass и CI success перед слиянием.

### 16.1.2 — Kill Zones Chart Integration

База `1842a81e7259683f7e92647a5c7ea73dd909dd84`, ветка `codex/kill-zones-chart`; [спецификация, проверки и JSONL](knowledge/smc-ict/kill-zones-chart.md). Общий interval planner сохраняет публичное ядро, projection сразу собирает contained High/Low без observations graph. Отдельный bounded module Worker и lazy session-range renderer, SMC/ICT checkbox/gear, сохранение custom/profile/window/style/depth. На crossing нет выдуманных экстремумов; current/ended и partial/unavailable явные.

Рабочий KZ cap500, default500; большие диагностические результаты не меняют production. Четыре прежних Chart Projection3264/raw1000 и остальные budgets сохранены. Реальный Chromium canvas/mobile viewport/совместное включение/cleanup проверены; физический iPhone и память длительных сессий остаются открытыми. Предыдущие609 тестов сохраняются;620pass итоговых regression/every-prefix/Worker/render проверок, build/smoke success. Авторские часы ICT, runtime tzdb/MOEX и mobile memory gate остаются открытыми.

Отдельный PR без автоматического слияния; актуальный SHA/CI фиксируется в PR после push. Следующий шаг — аудит16.1.2 и телефонная проверка владельцем;16.2 SMT только по отдельному заданию. Контекст/checkpoint и проверка полноты не позднее PR139 сохраняются. Персональное mobile-first назначение и Classic Price Action/Profitunity не меняются.

### PR131 — адаптер времени и повторные обновления

Доработка от `e7d3cd5c26e195b5a0d17eb3344dea82d8b41b01`: только Kill Zones использует существующий `candleCloseTime`, а не начало следующей свечи. Неизменный ограниченный вход, открытый хвост и визуальные настройки не перезапускают Worker и не очищают результат. Реальные ревизии, контекст, профиль и закрытие current по часам вызывают пересчёт. Бюджеты/renderer/другие SMC неизменны. Проверки — адресные, полный suite/build/smoke и CI текущего HEAD; прежние benchmark не повторяются. [PR131](https://github.com/medoed116/pricesketch/pull/131) объединён в main (`b643be35b161073766cb9e857d627a3f27dc12d1`).

### 16.1.3 — часовой пояс отображения графика и якорение подписей

PR131 объединён в main (`b643be35b161073766cb9e857d627a3f27dc12d1`), Kill Zones на физическом iPhone приняты владельцем. Текущий отдельный PR добавляет фиксированные UTC−5…UTC+5 с городами и динамические `America/New_York`, `Europe/London`, `Europe/Berlin` (Франкфурт) с автоматическим DST. Default UTC+3. В меню «Тип графика» варианты разделены на «фиксированные UTC, без DST» и «динамические IANA, DST». Настройка сохраняется в localStorage (`pricesketch.chart.display-timezone.v1`). Она форматирует шкалу, crosshair и связанные видимые отметки времени; исходные timestamps, OHLC, агрегация, вычисления и Kill Zones profiles сохраняются. Показанное для фиксированного города смещение намеренно постоянно и может не совпадать с его гражданским часовым поясом в другую эпоху.

Подписи FVG/IFVG/OB и общие подписи Price Action/Profitunity теперь располагаются от текущих `timeToCoordinate`/`priceToCoordinate` якорей; невидимые якоря не прижимаются к краю viewport. При прокрутке, zoom и смене таймфрейма позиции пересчитываются вместе с объектами. Проекцию и математику не меняли. На физическом iPhone следует проверить выбор зоны после перезапуска, обе стороны DST, глубокую историю и сохранение разметки.

План подписей фиксированных смещений16.1.3: UTC−5 Богота, −4 Ла-Пас, −3 Буэнос-Айрес, −2 Фернанду-ди-Норонья, −1 Прая, UTC Рейкьявик, +1 Лагос, +2 Йоханнесбург, +3 Москва, +4 Дубай, +5 Ташкент. Динамические Нью-Йорк/Лондон/Франкфурт — отдельные варианты с DST.

Приёмка доработки PR131:625pass, build/isolated smoke и целевой Chromium success; [отчёт](knowledge/smc-ict/kill-zones-chart.md). Следующие этапы не реализуются; CI актуального SHA фиксируется в PR перед любым слиянием.

### Внеплановая задача — обозначения волн Эллиотта

PR132 объединён в main (`ccd2de8`); выбор часового пояса графика и закрепление подписей SMC приняты владельцем на физическом iPhone. Отдельный PR от этой базы улучшает читаемость пяти типов разметки Эллиотта на всех степенях: единый шрифт 13 px, компактная окружность диаметром не менее 20 px и цвет обозначений из стиля волны. Переключатель «Соединительные линии» включён по умолчанию; старые разметки без поля сохраняют линии, отключение не удаляет вершины и подписи. Проверки и CI актуального HEAD фиксируются в PR. Этап 16.2 не начат.

### 16.2.1 — SMT Divergence Engine

База main после PR133 — `474fcb944ec87d76acc6f46070a0c8717d174143`. [PR134](https://github.com/medoed116/pricesketch/pull/134) открыт без слияния. Актуальные HEAD и CI / test-and-build фиксируются в PR после push. Следующий шаг — проверка этого ядра, 16.2.2 не начат.

[Контракт и источники](knowledge/smc-ict/smt.md) — независимый batch поверх PivotConfirmationCore для двух рядов одного TF, FIFO по UTC, два окна, направление относительно A, отдельные тики и время доступности. ICT HTTP 403, правила проектные. Только синтетика, без подключения пар, графика, Worker или изменения лимитов. [14 целевых тестов](../../tests/smt.test.ts), локально bun test 645 pass, 0 fail, build и изолированный Worker smoke build успешны. [Однократные замеры](knowledge/smc-ict/benchmark-smt.jsonl) до исправления покрытия для 500 / 5000 / 50000 свечей на ряд — 4,501 / 14,843 / 62,345 мс.

После `f0c69fb` устранено ложное сопоставление разнесённых историй при большом допуске. FIFO требует пересечения непрерывных участков до подтверждений pivot. Проверены частичное покрытие, задержки, пропуски и префиксы. Контракты и ID сохранены.

### 16.2.2 — SMT Market Data & Synchronization

PR134 объединён в main, база `d2cdf4e74ac176b7a485b09be11480c895ac5b11`. [Адаптер и проверка IRUS.P/IRUS](knowledge/smc-ict/smt-market.md) поверх market.ts, одна страница на инструмент, проверка UTC-интервалов и свежести, отмена и повторное использование страниц. Подтверждена техническая совместимость на ограниченном участке 15m. На границах сессий возможен отказ, история доставки и корреляция неизвестны. Ядро и production не менялись.

[10 новых тестов](../../tests/smt-market.test.ts), всего 655 pass, 0 fail. Build и изолированная сборка Worker smoke успешны. Отдельный PR ветки `codex/smt-market-sync` без слияния, точный HEAD и результат CI / test-and-build фиксируются в PR. Далее проверка адаптера. 16.2.3 не начат.

Уточнение [PR135](https://github.com/medoed116/pricesketch/pull/135) от `d644133`. [Матрица 11 TF × 2 глубины](knowledge/smc-ict/smt-market.md) на одинаковых страницах до и после правок. Для неизвестной длительности на границе расписания сохранён отказ с диагностикой. Первичные end не подтверждены (ISS 503). На двух сборках 15m×100 проверена стабильность ID. Для адаптера добавлена ревизия окна события, математика не менялась. 27 адресных и 658 полных тестов прошли, обе сборки успешны. PR открыт без слияния, CI актуального HEAD указан в PR. Следующий шаг — проверка уточнений, 16.2.3 не начат.

### 16.3.1 — Structural Inducement v1

База main после объединения PR135 — `e0009b2150b40dd4aec502e660e6166a3f0a2d60`. UI SMT отложен. В [сохранённой матрице IRUS.P/IRUS](knowledge/smc-ict/smt-market.md) только 15m × 100 дало ready; стабильность одного ID на двух публикациях подтверждена, корреляция неизвестна.

[Контракт IDM и источники](knowledge/smc-ict/structural-idm.md), [префиксные и сценарные тесты](../../tests/structural-idm.test.ts). Выбор internal pivot только на закрытии swing BOS с исходной живой single-активацией. Последующие закрытия сохраняют причины завершения совместно. Каноническая эквивалентность ICT не подтверждена. Отдельный PR ветки `codex/structural-idm-v1`, HEAD и CI / test-and-build фиксируются в PR. Далее ревью 16.3.1; этап 16.3.2 не начат.

Проверены 11 целевых сценариев IDM, production build (включая TypeScript) и изолированная сборка Worker smoke. Полный прогон и проверка актуального SHA доступны в PR.

### 16.3.2 — Structural IDM на графике

База `a8d7fc6a55efccc222b879f65445f02ced1c8723` после PR136. Отдельная проекция в Worker, консервативное окно до 500 свечей, настройки SMC/ICT и привязка к бару BOS. [Данные SBER и IRUS.P, замер и ограничения](knowledge/smc-ict/structural-idm.md), [адресные регрессии](../../tests/idm-chart.test.ts), [Chromium на мобильном viewport](../../scripts/check-idm-chart.cjs). В синтетическом сценарии проверены переключения TF/тикера, совместный Swing Pivots, отображение подписей и счётчик вычислений. Ручная проверка Safari на iPhone остаётся открытой.

Отдельный PR ветки `feat/structural-idm-chart` для ревью. Фактический результат обязательного CI / test-and-build привязан к SHA в Checks PR. Следующий шаг — ревью и проверка на устройстве.

Уточнение PR137: восстановление IDM после ошибки Worker при следующем обновлении снимка, начальные history=false и dashed с сохранением пользовательских настроек. Адресная проверка Chromium использует минутные свечи и проверяет закрытие, открытый хвост и повтор после ошибки. Проверки актуального HEAD фиксируются в PR. Этап 16.4 не начат.

### 16.3.3 — каталог инструментов, ручная сортировка, экспирация и спецификации

PR139 объединён, база `421dc97`. Этап IDM завершён; по сообщению владельца в задании все семь проверок на физическом iPhone пройдены. Это подтверждение владельца относится к IDM, а не к новому этапу 16.3.3.

[Контрольная точка и ограничения 16.3.3](instruments-16-3-3.md), [аудит ISS](instruments-iss-audit.json), `tests/instruments.test.ts`, `scripts/check-instruments.cjs`. Добавлены 12 ID без дубликатов IMOEXF/USDRUBF; старые серии/разметка сохранены. Единый реестр содержит спецификации, fixed/dynamic/unknown, происхождение и неизвестную дату актуальности. Порядок редактируется пальцем и сохраняется, экспирация отображается в списке и на графике. [Будущая линия данных позиции](deferred.md) зафиксирована только в документации.

Локально: 686 pass, 0 fail, production build и Worker smoke build успешны. Рыночная приёмка открыта: все 14 SECID вернули HTTP 503 на метаданные и свечи, поэтому реальные количества по 11 TF и параметры не подтверждены. Следующий шаг — повторить аудит ISS, проверить фактическую публикацию/индикаторы на новых рядах и интерфейс на iPhone. [PR140](https://github.com/medoed116/pricesketch/pull/140) открыт как черновик ветки `feat/16-3-3-instruments`, без слияния; код реализации — `ef67e5fbefd7618f79d7ebe76e86f772f9062768`. Точный итоговый HEAD и CI актуального коммита фиксируются в Checks PR. Мобильный Chromium подтвердил перетаскивание между категориями, автопрокрутку, сохранение/сброс порядка, 12×11 переключений, сохранность старой GD1-разметки, магнита и избранного; отдельный прогон IDM/Swing Pivots для GDM7 также прошёл на фикстурах. Повторная попытка ISS после возобновления сессии снова дала HTTP 503. PO3 не начат, SMT не возобновлён.

Уточнение PR140 после `309e63c`: введена политика unavailable для новых инструментов без свежей/резервной истории; старые шесть сохраняют fail-closed, целый резерв и его атомарное копирование имеют приоритет. Регрессия запускает настоящий сборщик с отказом всех новых, проверяет 66 обновлённых рядов старых и фатальный отказ SBER. Добавлена компактная спецификация выбранного инструмента без PnL и изменения брокерских параметров. Отдельный workflow `Market data dry run` проверяет два контрольных запроса в штатном GitHub Actions перед аудитом/пробной сборкой; production-деплой отсутствует. Результаты Actions и актуальный CI фиксируются в PR140 и [отчёте](instruments-16-3-3.md). PR остаётся черновиком до устранения блокера ISS, без слияния.

Результат уточнения: [GitHub Actions dry run](https://github.com/medoed116/pricesketch/actions/runs/50004850445) на `68a3933` успешен. ISS доступна, все 14 SECID и проверяемые параметры совпали; брокерские значения не заменены. Все 18 инструментов собраны на 11 TF без stale/incomplete/skipped, 104,124 с и 47 241 817 байт данных. [Первичные отчёты и матрица количества свечей](instruments-16-3-3.md#результат-штатного-github-actions--17122026) сохранены. 12 расхождений свечей: 11 открытых интервалов и отдельный отсутствующий ISS 10m-бар PDM7 10:40; не исправлялись молча. CEM7 — 4 дневные свечи, прогрев ограничен. 692 теста прошли после одного повторного прогона из-за таймаута старого Liquidity-теста; сборки и мобильная спецификация проверены. Полная сборка доказана для этого запуска Actions; стабильная доступность не гарантируется. PR140 без слияния; следующий шаг — проверка владельцем на iPhone и рассмотрение сохранённых расхождений.

Повторный контроль `7abe317` ([run50005893828](https://github.com/medoed116/pricesketch/actions/runs/50005893828)): IMOEXF timeout15с, MMH7 HTTP200; аудит/сборка автоматически skipped. [Доказательство](market-audit-140/probe-repeat.json) сохранено. PR140 остаётся черновиком: текущий блокер — нестабильность ISS при повторном контроле, несмотря на успешный полный снимок. Диагностический workflow переведён на ручной запуск для экономии повторных запросов; обязательный CI остаётся на каждом PR HEAD.

PR142: исправлена групповая BE в `src/position-engine/`: одиночная и групповая оценка используют единый `groupNetPnL`, BE решается по текущему `pointValue`, а `entryPointValue` остаётся только базой входного номинала/веса. Ценозависимая модель стоимости пункта не определена, поэтому для неё BE не экстраполируется. Добавлены long/short с различными entry/current PV, комиссии, частичное закрытие, realized PnL и проверки теоретической/исполнимой BE; формулы отражены в [спецификации](position-calculator.md). Локально: 715 тестов, production build, Worker smoke build и `git diff --check` успешны. CI `test-and-build` [run50231445192](https://github.com/medoed116/pricesketch/actions/runs/50231445192) прошёл на `e81791c`. PR142 открыт без слияния; следующий шаг — ревью и проверка на телефоне.

PR143 follow-up на базе HEAD `5ab81c7`: финансовые записи — источник истины, проекция IndexedDB восстанавливается идемпотентно, стабильные ID предотвращают дубликаты; намеренное скрытие хранится отдельно от pending/error sync. Удаление рисунка и графический Undo/Redo не меняют позиции/журнал/баланс. Закрытия сначала сохраняются финансово и только потом синхронизируются. Entry fee components пересчитываются из начальных сумм. Backup v1 сохраняет совместимость и содержит опциональные финансовые buckets. Добавлены lifecycle tests 10→4+6→edit4→2→delete, split fee 80+20, long/short snapshots, backup round-trip и rollback-marker ошибки. LocalStorage/IndexedDB не дают общей атомарности; при недоступном workspace линия остаётся error до повторного выбора тикера. Chromium есть, но headless harness не выдал DOM и завершился timeout 10s с crashpad/runtime setup errors; E2E не засчитан. Текущий PR остаётся открытым без слияния; следующий шаг — проверить CI на новом HEAD и устранить E2E runtime blocker.

PR143 follow-up: независимое ревью выявило риск сцепления денег с IndexedDB линиями. В этой правке графический Undo/Redo и отсутствие линии отделены от финансовых записей; синхронизация линии отмечается pending/error, LocalStorage три ключа защищены rollback marker. Backup v1 получает необязательный финансовый блок с обратной совместимостью. Затронуты межзаписные инварианты и сохранение поля/снимков при редактировании позиции. Текущая база PR — `747ab35`; новый HEAD и проверки ещё не опубликованы. CI и ограничения обновить после push.

### PR #143 — синхронизация финансовых линий (последняя доработка)

Проекция IndexedDB принадлежит только линиям с `positionLink.projectionOwner = "portfolio"`. Синхронизация заменяет эти линии из финансовых записей, сохраняет самостоятельные/legacy-линии PR142 и не трактует отсутствие рисунка как финансовую отмену. Скрытие хранится отдельно в финансовой позиции; повторное восстановление не добавляет пользовательский Undo/Redo и сохраняет ручные настройки линии. Записи графика сериализуются по тикеру, а вызовы проекции проверяют текущую ревизию портфеля и документа.

Создание/правка привязанной «Линии данных» и частичное закрытие направляются в финансовый контроллер; финансовое состояние сохраняется до синхронизации графа. Финансовые submit защищены блокировками по ID, используют актуальную запись из портфеля. Проекция в `src/drawings/position-projection.ts`; последовательность операций — `src/drawings/sync-queue.ts`; команды линии — `src/drawings/position-line-actions.ts`. Финансовые формулы и расчёт комиссий не менялись.

Проверки этого изменения: `tests/position-projection.test.ts`; `tests/position-browser-harness.py` запускает реальный Vite app в Chromium с мобильным viewport, настоящей IndexedDB `replicatw.drawings`, fixture рынка GLDRUBF, legacy PR142 линией и финансовым сценарием открытия 10 → закрытия 4+6 → правки 4→2 → удаления закрытия → повторного закрытия остатка → перезапуска. Файл `tests/position-browser-harness-results.json` содержит последний фактический отчёт. Ограничение harness: ошибки LocalStorage/IndexedDB и недоступный workspace не подменяются браузерным storage, поэтому эти отказные режимы подтверждаются адресными тестами/обработкой приложения, а не заявляются как E2E сценарии. PR #143 остаётся открытым.

### PR #143 — адресные дефекты синхронизации (после `b8359ce`)

`reconcilePositionProjection` проверяет уникальность ID всего входного документа и результата. Преобразование прежней info-line в проекцию выполняется явно по её ID и заменяет линию на месте; остальные пользовательские и PR142 legacy-рисунки остаются нетронутыми. Ручная комиссия остатка в редакторе сверяется с остатком, полученным из ядра и журнала, и при несовпадении операция отклоняется с сообщением. Редактор линии сохраняет исходный объём позиции при пересчёте после частичных закрытий.

Операция различает несохранённое действие, финансовый commit с успешной проекцией и финансовый commit с pending/error проекцией. При ошибке IndexedDB позиция и закрытие остаются committed, но получают error; закрытие с устаревшей/ошибочной проекцией блокируется до восстановления. Это исключает повторное финансовое закрытие при повторе визуального действия.

Chromium harness прошёл подключение существующей обычной линии, правку направления/объёма и частичное закрытие через её свойства. Отказ IndexedDB подтверждён в браузере: финансовое закрытие попало в журнал один раз, повтор был заблокирован, перезапуск восстановил проекцию без дубликатов. Отдельная проверка сверила независимый расчёт по entry/exit параметрам, UI cash balance и net PnL сохранённого журнала: `100087.99 ₽` во всех трёх представлениях. Результаты и сценарий сохранены в `tests/position-browser-harness-results.json` и `tests/position-browser-harness.py`. Полный `bun test` — 730 pass, 0 fail; TypeScript `--noEmit` прошёл. Chromium E2E прошёл все 15 проверок; независимый расчёт, отображённый баланс и сумма чистого PnL журнала совпали на 100087.99 ₽. Production/Worker builds и diff-check выполняются перед публикацией; после commit обязателен CI актуального SHA. PR остаётся открытым без слияния.


### PR #150 — проверка публикации и резервная миграция (Draft, не слит)
- База: main b8884d0; ветка `fix/pages-confirmed-higher-frames`.
- Проверка H3/H4 сверяет OHLCV по корзинам; отсутствие опубликованной корзины требует наблюдений 1m/10m в отсутствующем нативном H1.
- Fallback 5→6 пересчитывает 5m/15m/30m, восстановленный H1, подтверждённые H3/H4 и W/M; проверяет целостность страниц и tail, отказывает неизвестной миграции.
- Версия публичных данных повышена до 6. Регрессии на миграцию, HTTP 503, исключения корзин добавлены.
- CI для прежнего HEAD 27f3072 прошёл (run 50491818031); CI окончательного HEAD, полная производственная сборка и публикация ещё не подтверждены.
- Следующий шаг: дождаться CI актуального HEAD, проверить публикационную цепочку 18×11, fallback и ограничения источника ISS; без слияния до разрешения владельца.
