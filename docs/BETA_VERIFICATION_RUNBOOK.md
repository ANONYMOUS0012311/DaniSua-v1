# DaniSua — Assisted Verification Runbook

## Scope

This runbook is only for the three exact pilot variants in `data/beta_pilots.json`.

A candidate offer does **not** count as fresh because it exists in the catalog. It counts only after the retailer page has been checked and the observation is recorded in the persistent SQLite database.

Verification records live in SQLite and its backups, not in the public repository.

## Required fields

For every offer verify and record:

- exact `productId` / variant;
- store;
- seller;
- price;
- shipping;
- final cost;
- stock;
- condition;
- final product URL;
- image or verified placeholder decision;
- GTIN/EAN when available;
- verifier;
- `observedAt`.

Closed beta policy requires:

- `condition = new`;
- `stock = true`;
- shipping must be a known non-negative number;
- seller/store must pass trust policy;
- offer must not be conditional or `needs_review`;
- exact variant identity;
- fresh `observedAt` (<= 2h);
- at least two distinct eligible stores for each exact pilot variant.

## Time semantics

Record the real observation time in UTC ISO 8601, for example:

`2026-12-12T14:30:00Z`

The UI converts that timestamp to `Europe/Rome` and labels it as Italian time.

Do not use ingestion time as observation time. `ingestedAt` is written separately when the verification is persisted.

## Before verification

1. Confirm production uses the persistent database:
   `DANISUA_SOURCE_MODE=database`.
2. Confirm `DANISUA_DB_PATH` points inside `/var/data`.
3. Create a backup:
   `npm run db:backup -- --label pre-verification`.
4. Read `data/beta_pilots.json` and work only on its candidate offers.

## Verify one offer

Open the retailer product page and confirm the exact variant. Then run:

```bash
npm run beta:verify-offer -- \
  --offer-id real-unieuro-iphone17-256-black \
  --verified-by T0 \
  --observed-at now \
  --price 0 \
  --shipping 0 \
  --stock true \
  --condition new \
  --seller "REPLACE_WITH_VERIFIED_SELLER" \
  --url "REPLACE_WITH_FINAL_PRODUCT_URL"
```

Replace `--price 0` with the observed price. Never use 0 as a placeholder.

Optional verified fields:

```bash
--image "https://..." \
--gtin "..." \
--source-updated-at "2026-12-12T14:25:00Z"
```

If the image cannot be tied confidently to the exact variant, omit `--image`; the frontend must use a placeholder instead.

## After each variant

After two or more stores for one exact variant have been verified:

1. confirm seller, price, shipping, final cost, stock and condition again in the command output;
2. do not count a marketplace seller unless it is explicitly trusted;
3. do not convert an unknown shipping cost to zero;
4. do not mark a conditional price as standard;
5. if identity or price is suspicious, leave it out and send it to review instead of forcing the gate.

## Ready-to-test check

Once all three exact variants have at least two eligible stores inside the 2-hour freshness window:

```bash
npm run beta:closed-check
npm run test:live-production
npm run test:closed-beta-journey
```

The product is ready to test only if all three commands pass and `/health` reports `readyForClosedBeta: true`.

## Backup / restore evidence

Backup:

```bash
npm run db:backup -- --label before-gate
```

Automated backup/restore semantics are covered by:

```bash
npm run test:runtime-storage
```

The test creates a SQLite database, writes a real observation timestamp, snapshots it with SQLite `VACUUM INTO`, restores a second database, and verifies the persisted offer fields.
