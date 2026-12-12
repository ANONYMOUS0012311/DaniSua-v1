const {
  openDatabase,
  closeDatabase,
} = require("../server/db/database");

const {
  getDatabasePath,
} = require("../server/sources/database");

const {
  verifyOffer,
} = require("../server/db/manualVerification");


function getArg(
  name
) {
  const prefix =
    name + "=";

  const inline =
    process.argv.find(
      arg =>
        arg.startsWith(
          prefix
        )
    );

  if (inline) {
    return inline.slice(
      prefix.length
    );
  }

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


function parseBoolean(
  value,
  name
) {
  if (
    value === "true"
  ) {
    return true;
  }

  if (
    value === "false"
  ) {
    return false;
  }

  throw new Error(
    `${name} must be true or false`
  );
}


const databasePath =
  getArg(
    "--db"
  ) ||
  getDatabasePath();

let db = null;

try {
  const stockRaw =
    getArg(
      "--stock"
    );

  db =
    openDatabase(
      databasePath
    );

  const result =
    verifyOffer(
      db,
      {
        offerId:
          getArg(
            "--offer-id"
          ),
        verifier:
          getArg(
            "--verified-by"
          ),
        observedAt:
          getArg(
            "--observed-at"
          ) ||
          "now",
        price:
          getArg(
            "--price"
          ),
        shipping:
          getArg(
            "--shipping"
          ),
        stock:
          parseBoolean(
            stockRaw,
            "--stock"
          ),
        condition:
          getArg(
            "--condition"
          ),
        seller:
          getArg(
            "--seller"
          ),
        url:
          getArg(
            "--url"
          ),
        image:
          getArg(
            "--image"
          ),
        gtin:
          getArg(
            "--gtin"
          ),
        sourceUpdatedAt:
          getArg(
            "--source-updated-at"
          ),
      }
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
} catch (error) {
  console.error(
    JSON.stringify(
      {
        ok: false,
        databasePath,
        error:
          error
            ?.message ||
          String(error),
      },
      null,
      2
    )
  );

  process.exitCode = 1;
} finally {
  if (db) {
    closeDatabase(
      db
    );
  }
}
