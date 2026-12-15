# Trading Intelligence Toolkit for pricesketch

This directory is the maintained engineering knowledge base for researching, designing, implementing, and auditing trading indicators and strategies in pricesketch. It is internal development infrastructure, not an application feature or product rebrand. The official project name remains pricesketch.

## Start here

1. Read the root AGENTS.md and the project skill at .agents/skills/pricesketch-trading-intelligence/SKILL.md for any task involving trading calculations or market signals.
2. Read architecture.md and conventions.md before integration work.
3. Select only the relevant specialist reference under the skill's references directory.
4. Use mathematical-standards.md to specify calculations and validation-standard.md to state what evidence supports a claim.
5. Use existing-indicators-audit.md for the current code-level inventory. It is a preliminary audit, not a claim of independent reference equivalence.
6. Use sources.md to identify external primary sources and their current verification status.
7. Use development-workflow.md and the templates when proposing or implementing a new module.

## Knowledge status

The project code, tests, configuration, repository instructions, and current checkout metadata were inspected for this baseline. External documentation and exchange documentation were not opened during this task; their links are a research register, not a claim of verified contents. Statuses and limits are recorded in sources.md and the audit.

Update these documents when source code or data publication behavior changes. Keep observed facts, design recommendations, and unknowns clearly separated. Do not change production algorithms as part of a documentation-only audit.

[Математические спецификации и контрольные примеры для двенадцати индикаторов](knowledge/README.md)

[Balanced Price Range: строгая модель, API и состояния](knowledge/smc-ict/bpr-engine.md) · [Валидация дисбалансов](knowledge/smc-ict/imbalance-validation.md)
[Источники и пределы авторской сверки дисбалансов](knowledge/smc-ict/imbalance-sources.md) · [Итоговые проверки этапа8](knowledge/smc-ict/imbalance-validation.md)
[Dealing Range, Premium/Discount/EQ и OTE](knowledge/smc-ict/dealing-range-engine.md) · [Результаты этапа9](knowledge/smc-ict/dealing-range-validation.md)
[Multi-Timeframe Engine](knowledge/smc-ict/multi-timeframe-engine.md) · [Проверки этапа10](knowledge/smc-ict/multi-timeframe-validation.md)

[Classic Price Action: определения, источники, API и причинность](knowledge/classic-price-action.md)

[Bill Williams / Profitunity: издания, аудит, формальные условия и ограничения](knowledge/profitunity.md)

[Profitunity v2: отдельные версии, Balance Line / Zones и подтверждение I](knowledge/profitunity-profiles-validation.md)

[Авторские стратегии: аудит, источники и формальные соглашения](author-strategies/audit.md) · [Валидация и ограничения](author-strategies/validation.md)

[Глубина расчёта отдельно от истории графика и диагностика iPhone](calculation-depth.md)

- [Расширенная диагностика2000/3264](extended-diagnostics.md): изолированный synthetic Worker, нагруженные формации, прежние бюджеты и ручная проверка iPhone.

- [SMC Chart Projection](smc-chart-projection.md): только геометрия всех9 вычислителей внутри Worker, frozen equivalence и диагностические измерения.

- [Chart Projection Capacity3264](chart-projection-capacity.md): отдельная рабочая ёмкость, телефонные отчёты и границы проверки.

- [Этап16.1 — независимое ядро Kill Zones](knowledge/smc-ict/kill-zones-engine.md), [источники](knowledge/smc-ict/kill-zones-sources.md), [валидация/бенчмарки](knowledge/smc-ict/kill-zones-validation.md).
