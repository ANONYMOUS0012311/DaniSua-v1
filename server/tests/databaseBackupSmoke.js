const fs = require("fs");
const path = require("path");

const {
  openDatabase,
  upsertOffer,
  closeDatabase,
} = require("../db/database");

const {
  exportDatabase,
} = require("../../scripts/backup-database");


function assert(
  condition,
  message
) {
  if (!condition) {
    throw new Error(
      message
    );
  }
}


function main() {
  const tempDir =
    path.join(
      __dirname,
      "backup-test"
    );

  const dbPath =
    path.join(
      tempDir,
      "danisua.sqlite"
    );

  const outputDir =
    path.join(
      tempDir,
      "exports"
    );

  fs.rmSync(
    tempDir,
    {
      recursive: true,
      force: true,
    }
  );

  fs.mkdirSync(
    tempDir,
    {
      recursive: true,
    }
  );

  let db = null;

  try {
    db =
      openDatabase(
        dbPath
      );

    upsertOffer(
      db,
      {
        id:
          "backup-test-offer",
        source:
          "test",
        store:
          "Test Store",
        productId:
          "apple-iphone-17-256-black",
        familyId:
          "apple-iphone-17",
        title:
          "Apple iPhone 17 256 GB Nero",
        offer_price:
          999,
        currency:
          "EUR",
        old_price:
          null,
        shipping_price:
          0,
        stock:
          true,
        url:
          "https://example.com/iphone17",
        updatedAt:
          null,
        observedAt:
          "2026-12-12T10:00:00Z",
        sourceUpdatedAt:
          "2026-12-12T09:55:00Z",
      }
    );

    const persisted =
      db.prepare(
        "SELECT observed_at, ingested_at, source_updated_at FROM offers WHERE id = ?"
      )
        .get(
          "backup-test-offer"
        );

    assert(
      persisted.observed_at ===
        "2026-12-12T10:00:00Z",
      "SQLite deve conservare observedAt reale senza sostituirlo con ingestedAt"
    );

    assert(
      typeof persisted.ingested_at ===
        "string" &&
      persisted.ingested_at !==
        persisted.observed_at,
      "SQLite deve registrare ingestedAt separatamente"
    );

    assert(
      persisted.source_updated_at ===
        "2026-12-12T09:55:00Z",
      "SQLite deve conservare sourceUpdatedAt separatamente"
    );

    closeDatabase(
      db
    );

    db = null;

    const result =
      exportDatabase(
        dbPath,
        outputDir
      );

    assert(
      fs.existsSync(
        result.sqliteBackup
      ),
      "Il backup SQLite deve esistere"
    );

    assert(
      fs.existsSync(
        result.jsonExport
      ),
      "L'export JSON deve esistere"
    );

    const exported =
      JSON.parse(
        fs.readFileSync(
          result.jsonExport,
          "utf8"
        )
      );

    assert(
      exported.offerCount ===
        1 &&
      exported.offers[0]
        ?.id ===
        "backup-test-offer",
      "L'export JSON deve contenere l'offerta persistita"
    );

    const restored =
      openDatabase(
        result.sqliteBackup
      );

    try {
      const row =
        restored
          .prepare(
            "SELECT COUNT(*) AS count FROM offers"
          )
          .get();

      assert(
        Number(
          row.count
        ) === 1,
        "La copia SQLite deve essere apribile e contenere i dati"
      );
    } finally {
      closeDatabase(
        restored
      );
    }

    console.log(
      "✅ DATABASE BACKUP — SQLite copy + JSON export + restore"
    );
  } finally {
    if (db) {
      closeDatabase(
        db
      );
    }

    fs.rmSync(
      tempDir,
      {
        recursive: true,
        force: true,
      }
    );
  }
}


try {
  main();
} catch (error) {
  console.error(
    "❌ DATABASE BACKUP",
    error.message
  );

  process.exitCode = 1;
}
