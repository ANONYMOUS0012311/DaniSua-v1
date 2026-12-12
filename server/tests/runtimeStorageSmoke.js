const fs = require("fs");
const path = require("path");
const os = require("os");

const {
  openDatabase,
  upsertOffer,
  getOfferById,
  listOfferPriceHistory,
  closeDatabase,
} = require("../db/database");

const {
  backupDatabase,
  restoreDatabase,
} = require("../db/runtimeStorage");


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
    fs.mkdtempSync(
      path.join(
        os.tmpdir(),
        "danisua-storage-"
      )
    );

  const databasePath =
    path.join(
      tempDir,
      "runtime.sqlite"
    );

  const backupDirectory =
    path.join(
      tempDir,
      "backups"
    );

  const restorePath =
    path.join(
      tempDir,
      "restored.sqlite"
    );

  const observedAt =
    "2026-12-12T10:15:00Z";

  let db = null;

  try {
    db =
      openDatabase(
        databasePath
      );

    upsertOffer(
      db,
      {
        id:
          "storage-test-offer",
        source:
          "manual-verification",
        store:
          "Store A",
        seller:
          "Store A",
        productId:
          "pilot-a",
        familyId:
          "family-a",
        title:
          "Pilot A",
        offer_price:
          799,
        currency:
          "EUR",
        old_price:
          null,
        shipping_price:
          0,
        stock:
          true,
        condition:
          "new",
        url:
          "https://example.com/pilot-a",
        observedAt,
        ingestedAt:
          "2026-12-12T10:16:00Z",
        sourceUpdatedAt:
          null,
        pricing: {
          conditional:
            false,
        },
        productMatch: {
          confidence:
            1,
          reason:
            "exact_variant",
        },
      }
    );

    const history =
      listOfferPriceHistory(
        db,
        "storage-test-offer"
      );

    assert(
      history.length ===
        1 &&
      history[0]
        .observedAt ===
        observedAt,
      "Price history deve usare observedAt reale, non l'ora di ingestion"
    );

    closeDatabase(
      db
    );

    db = null;

    const backup =
      backupDatabase({
        databasePath,
        backupDirectory,
        label:
          "smoke",
      });

    assert(
      fs.existsSync(
        backup.backupPath
      ) &&
      backup.sizeBytes > 0,
      "Backup SQLite deve esistere ed essere non vuoto"
    );

    restoreDatabase({
      backupPath:
        backup.backupPath,
      restorePath,
    });

    db =
      openDatabase(
        restorePath
      );

    const restored =
      getOfferById(
        db,
        "storage-test-offer"
      );

    assert(
      restored !==
        null &&
      restored.offer_price ===
        799 &&
      restored
        .payload
        ?.observedAt ===
        observedAt &&
      restored
        .payload
        ?.condition ===
        "new",
      "Restore deve conservare offerta, observedAt e condition"
    );

    console.log(
      "✅ RUNTIME STORAGE — SQLite backup/restore + observedAt semantics"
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
    "❌ RUNTIME STORAGE",
    error.message
  );

  process.exitCode = 1;
}
