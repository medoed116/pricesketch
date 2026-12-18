# Local portfolio JSON import (schema v1)

Choose `Импорт позиций` in the Positions tab. File parsing, validation, preview and commit run in the browser. No upload or network request is made for the selected JSON. The chart can continue its normal market requests independently.

```json
{
  "schema": "pricesketch.local-portfolio",
  "version": 1,
  "deposit": 100000,
  "defaults": { "autoFollow": true, "followOffsetBars": 20 },
  "trades": [
    {
      "id": "demo-trade-001",
      "ticker": "GLDRUBF",
      "direction": "long",
      "quantity": 2,
      "entryPrice": 1000,
      "entryTime": "2026-01-15T10:30:00+03:00",
      "fee": { "brokerPct": 0.1, "exchangeRubPerUnit": 2 }
    },
    {
      "id": "demo-trade-002",
      "ticker": "EDM7",
      "direction": "short",
      "quantity": 1,
      "entryPrice": 1.12,
      "entryTime": "unknown",
      "fee": { "brokerPct": 0.05, "exchangeRubPerUnit": 3 },
      "pointValue": 1000,
      "tickSize": 0.0001,
      "lotSize": 1000,
      "goPerUnit": 15000
    }
  ]
}
```

`id` must be a stable unique string per trade. `ticker` must exist in `src/data/instruments.ts`. `quantity` is a positive integer number of shares/contracts. `entryPrice` is positive. `entryTime` must be ISO-8601 with `Z` or an explicit UTC offset, or the literal `unknown`; unknown entries are imported with timestamp zero and explicitly marked as needing correction in preview. `fee` is the per-side commission configuration; amounts are calculated by `src/position-engine/`.

The schema is versioned and rejects additional properties. Registry membership and consistency of any supplied static values are checked by the application after JSON shape validation.

```json
{
  "$schema": "https://json-schema.org/draft/2020-12/schema",
  "$id": "urn:pricesketch:local-portfolio:v1",
  "title": "PriceSketch local portfolio import v1",
  "type": "object",
  "additionalProperties": false,
  "required": ["schema", "version", "trades"],
  "properties": {
    "schema": { "const": "pricesketch.local-portfolio" },
    "version": { "const": 1 },
    "deposit": { "type": "number", "minimum": 0 },
    "defaults": {
      "type": "object",
      "additionalProperties": false,
      "properties": {
        "autoFollow": { "type": "boolean" },
        "followOffsetBars": { "type": "integer", "minimum": 0 }
      }
    },
    "trades": {
      "type": "array",
      "minItems": 1,
      "maxItems": 500,
      "items": {
        "type": "object",
        "additionalProperties": false,
        "required": ["id", "ticker", "direction", "quantity", "entryPrice", "entryTime", "fee"],
        "properties": {
          "id": { "type": "string", "minLength": 1, "maxLength": 128 },
          "ticker": { "type": "string", "minLength": 1 },
          "direction": { "enum": ["long", "short"] },
          "quantity": { "type": "integer", "minimum": 1 },
          "entryPrice": { "type": "number", "exclusiveMinimum": 0 },
          "entryTime": {
            "oneOf": [
              { "type": "string", "format": "date-time" },
              { "const": "unknown" }
            ]
          },
          "fee": {
            "type": "object",
            "additionalProperties": false,
            "required": ["brokerPct", "exchangeRubPerUnit"],
            "properties": {
              "brokerPct": { "type": "number", "minimum": 0, "exclusiveMaximum": 100 },
              "exchangeRubPerUnit": { "type": "number", "minimum": 0 }
            }
          },
          "pointValue": { "type": "number", "exclusiveMinimum": 0 },
          "tickSize": { "type": "number", "exclusiveMinimum": 0 },
          "lotSize": { "type": "number", "exclusiveMinimum": 0 },
          "goPerUnit": { "type": "number", "exclusiveMinimum": 0 }
        }
      }
    }
  }
}
```

The registry is authoritative for known lot size and tick fields; contradictory values are rejected. Dynamic fields may be supplied per trade: `pointValue`, `tickSize`, `lotSize`, and optional `goPerUnit`. For a dynamic instrument all three required values must be present. The `deposit` and `defaults` sections are optional and are only applied when separately selected in the preview. They never silently replace current account settings.

The importer skips IDs present in positions, journal history, or the local imported-ID marker. This prevents duplicate imports and reopening trades intentionally removed after a successful import. New records are committed through the portfolio position-line controller and projection synchronizer. Any rejected save or failed drawing persistence rolls back the portfolio buckets and affected drawing documents. Incomplete/invalid files cannot be confirmed.
