# Kill Zones — источники и статус16.1

Содержательная проверка14 декабря2026. Чужие Pine-исходники не переносились, полные статьи/видео не включаются в репозиторий. Ниже — фактически прочитанные страницы, а не только факт HTTP200.

| Источник/версия | Прочитанное содержание | Вывод и ограничение |
|---|---|---|
| [The Inner Circle Trader, Home](https://www.theinnercircletrader.com/), дата страницы не установлена | Представление Michael J. Huddleston и ссылки ICT Free Library/YouTube/Core Content | Доступен первичный авторский сайт, но точных часов Kill Zones на этой странице нет. |
| [ICT YouTube](https://www.youtube.com/@InnerCircleTrader) и [Core Content playlist из авторского сайта](https://www.youtube.com/watch?v=0LhteuLVuDU&list=PLVgHx4Z63paYzh3KwUFX0UHQUf31CAEXk) | Канал HTTP403 tunnel; лекции/таймкоды не просмотрены | Точные авторские версии/часы и трактовка DST не подтверждены. Содержимое видео не восстанавливается по названию. Playlist URL прочитан на сайте, отдельно видео не заявляется изученным. |
| [LuxAlgo ICT Killzones](https://www.luxalgo.com/library/indicator/ict-killzones/), на странице11Jan2023 | Разделы How to Trade/Settings/FAQ: Asian20:00–00:00, London Open02:00–05:00, New York07:00–09:00, London Close10:00–12:00; прямо указан **fixed UTC−5**, на NY wall clock летом час позже. Рекомендация intraday≤1h из-за coarse bars | Надёжно установлено описание **продукта LuxAlgo**, не первичное определение ICT. Это не совпадает с NY DST clock. Trading/performance claims в расчёт не перенесены. |
| [LuxAlgo ICT Killzones Toolkit](https://www.luxalgo.com/library/indicator/ict-killzones-toolkit/), на странице29Feb2024 | Описание Asian/London/New York AM/New York PM, интеграции OB/FVG/MSS, Settings и FAQ | Эта прочитанная страница не задаёт точных часов AM/PM. Не смешиваем её с часами standalone2023. PM preset не создан; custom окно поддержано. |
| [NIST DST](https://www.nist.gov/pml/time-and-frequency-division/popular-links/daylight-saving-time-dst), updated9Feb2026 | В2026 DST8Mar02:00→1Nov02:00; второе воскресенье марта — пропуск часа, первое воскресенье ноября — повтор; OS updates отвечают за местную конверсию | Первичный государственный источник для американских DST-векторов; не источник ICT и не утверждение всех биржевых календарей. |
| [IANA Time Zones](https://www.iana.org/time-zones), страница текущего релиза2026f/27Oct2026 | База хранит исторические offsets/DST и обновляется при политических изменениях; на странице есть изменение Cuba2026 | Нельзя объявлять Intl runtime закреплённым на текущем IANA release. Ядро сохраняет timeRulesVersion descriptor и фактические UTC boundaries в IDs. |
| [MDN Intl.DateTimeFormat](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/DateTimeFormat) | Explicit timeZone в примерах, default locale/timezone, форматирование parts и hour cycle | Техническая документация JS, не методология торговли. Текст не копировался; лицензии MDN не используются для переноса исходников. |

Дополнительные попытки: innercircletrader.net/tutorials/ict-killzones/ и /ict-kill-zones/ вернули202 с коротким challenge-body, не содержательные статьи. Неверные URL LuxAlgo blog/FXOpen/ATAS/Babypips вернули404 и не используются как доказательство. Путь docs.luxalgo.com/.../killzones открыл общую Price Action Concepts страницу, не конкретные часы. DuckDuckGo вернул202 challenge, результаты поиска не считаются изученными источниками.

## Выбранное соглашение

`researchNewYorkProfile()` — **pricesketch project-experimental**, не author-verified ICT и не копия LuxAlgo. Числа standalone2023 перенесены только как исходный материал **проектной NY wall-clock вариации**: Asian20–00, London02–05, AM07–09, London Close10–12. Часовой пояс America/New_York и automatic DST намеренно отличаются от фиксированного UTC−5 описания источника. Это изменение явно входит в имя/версию/provenance профиля. Он не выбирается молча: caller передаёт профиль явно. Нельзя подписывать его ICT2022/2021 или выдавать за доказанный стандарт автора.

Авторские версии точных часов, включая распространённое альтернативное AM07–10, будущие NY PM и holiday/session rules остаются открытыми. В engine нет модели подтверждённой авторской прибыльности/институциональных ордеров.

## MOEX

Прочитаны локальные moex.md, liquidity-deferred.md, multi-timeframe-engine.md, src/data/market-session.ts/candle-close.ts/moscow-time.ts. Московский прикладной scheduler не является версионированным календарём всех инструментов/аукционов. NY окна могут только помечать совпадение **по времени** с MOEX барами; основание считать их эффективными на MOEX отсутствует. MSK не меняет offset сезонно; разница с NY меняется из-за DST США. Дневные/недельные свечи не раскладываются на внутрисвечную траекторию, session completeness остаётся unknown. Silver Bullet/PO3 и прочие стратегии не реализованы.
