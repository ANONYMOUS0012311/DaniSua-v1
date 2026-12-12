const fs = require("fs");
const path = require("path");

const {
  openDatabase,
  listOffers,
  listOfferPriceHistory,
  listPendingReviews,
  closeDatabase,
} = require("../server/db/database");

const {
  getDatabasePath,
} = require("../server/sources/database");


function getArg(
  name
) {
  const index =
    process.argv.indexOf(
      name
    );

  if (
    index !== -1 &&
    process.argv[index + 1]
  ) {
    return process.argv[
      index + 1
    ];
  }

  return null;
}


function timestampForFile() {
  return new Date()
    .toISOString()
    .replace(
      /[:.]/g,
      "-"
    );
}


function exportDatabase(
  databasePath,
  outputDirectory
) {
  if (
    !fs.existsSync(
      databasePath
    )
  ) {
    throw new Error(
      `Database not found: ${databasePath}`
    );
  }

  fs.mkdirSync(
    outputDirectory,
    {
      recursive: true,
    }
  );

  const stamp =
    timestampForFile();

  const sqliteBackup =
    path.join(
      outputDirectory,
      `danisua-${stamp}.sqlite`
    );

  const jsonExport =
    path.join(
      outputDirectory,
      `danisua-${stamp}.json`
    );

  fs.copyFileSync(
    databasePath,
    sqliteBackup
  );

  let db = null;

  try {
    db =
      openDatabase(
        databasePath
      );

    const offers =
      listOffers(
        db
      );

    const payload = {
      exportedAt:
        new Date()
          .toISOString(),
      sourceDatabase:
        path.basename(
          databasePath
        ),
      offerCount:
        offers.length,
      pendingReviewCount:
        listPendingReviews(
          db
        ).length,
      offers:
        offers.map(
          offer => ({
            ...offer,
            priceHistory:
              listOfferPriceHistory(
                db,
                offer.id
              ),
          })
        ),
      pendingReviews:
        listPendingReviews(
          db
        ),
    };

    fs.writeFileSync(
      jsonExport,
      JSON.stringify(
        payload,
        null,
        2
      ),
      "utf8"
    );

    return {
      sqliteBackup,
      jsonExport,
      offerCount:
        payload.offerCount,
      pendingReviewCount:
        payload.pendingReviewCount,
    };
  } finally {
    if (db) {
      closeDatabase(
        db
      );
    }
  }
}


function main() {
  const databasePath =
    path.resolve(
      getArg("--db") ||
      getDatabasePath()
    );

  const outputDirectory =
    path.resolve(
      getArg("--output") ||
      process.env
        .DANISUA_BACKUP_DIR ||
      path.join(
        path.dirname(
          databasePath
        ),
        "backups"
      )
    );

  const result =
    exportDatabase(
      databasePath,
      outputDirectory
    );

  console.log(
    JSON.stringify(
      {
        ok: true,
        databasePath,
        ...result,
      },
      null,
      2
    )
  );
}


if (
  require.main ===
  module
) {
  try {
    main();
  } catch (error) {
    console.error(
      JSON.stringify(
        {
          ok: false,
          error:
            error.message,
        },
        null,
        2
      )
    );

    process.exitCode = 1;
  }
}


module.exports = {
  exportDatabase,
};
