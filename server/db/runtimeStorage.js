const fs = require("fs");
const path = require("path");

const products =
  require("../../data/products.json");

const localOffers =
  require("../../data/offers.real.json");

const {
  openDatabase,
  listOffers,
  upsertOffer,
  closeDatabase,
} = require("./database");

const {
  getDatabasePath,
} = require("../sources/database");


function readBoolean(value) {
  return String(value || "")
    .trim()
    .toLowerCase() ===
    "true";
}


function getBackupDirectory(
  env = process.env
) {
  const configured =
    String(
      env
        .DANISUA_DB_BACKUP_DIR ||
      ""
    )
      .trim();

  if (configured) {
    return path.resolve(
      configured
    );
  }

  return path.join(
    path.dirname(
      getDatabasePath()
    ),
    "backups"
  );
}


function escapeSqliteLiteral(
  value
) {
  return String(value)
    .replace(
      /'/g,
      "''"
    );
}


function buildBootstrapOffer(
  offer,
  product,
  ingestedAt
) {
  return {
    ...offer,
    source:
      offer.source ||
      "bootstrap-local",
    productId:
      product.id,
    familyId:
      product.familyId ||
      product.id,
    title:
      product.title,
    brand:
      product.brand ||
      null,
    model:
      product.model ||
      null,
    storage:
      product.storage ||
      null,
    ram:
      product.ram ||
      null,
    color:
      product.color ||
      null,
    condition:
      offer.condition ??
      null,
    gtin:
      offer.gtin ??
      product.gtin ??
      null,
    image:
      offer.image ??
      product.image ??
      null,
    observedAt:
      offer.observedAt ??
      null,
    sourceUpdatedAt:
      offer.sourceUpdatedAt ??
      offer.updatedAt ??
      null,
    ingestedAt,
    trust:
      offer.trust ||
      null,
    productMatch: {
      confidence:
        1,
      reason:
        "bootstrap_exact_product_id",
      decision:
        "AUTO_MATCH",
    },
  };
}


function bootstrapRuntimeDatabase({
  env = process.env,
} = {}) {
  const enabled =
    readBoolean(
      env
        .DANISUA_DB_BOOTSTRAP_LOCAL
    );

  const databasePath =
    getDatabasePath();

  if (!enabled) {
    return {
      enabled: false,
      databasePath,
      created: false,
      offers:
        fs.existsSync(
          databasePath
        )
          ? null
          : 0,
    };
  }

  fs.mkdirSync(
    path.dirname(
      databasePath
    ),
    {
      recursive: true,
    }
  );

  let db = null;

  try {
    db =
      openDatabase(
        databasePath
      );

    const existing =
      listOffers(
        db
      );

    if (
      existing.length > 0
    ) {
      return {
        enabled: true,
        databasePath,
        created: false,
        offers:
          existing.length,
      };
    }

    const productById =
      new Map(
        products.map(
          product => [
            product.id,
            product,
          ]
        )
      );

    const ingestedAt =
      new Date()
        .toISOString();

    let saved = 0;
    let skipped = 0;

    for (
      const offer of
      localOffers
    ) {
      const product =
        productById.get(
          offer
            ?.productId
        );

      if (!product) {
        skipped += 1;
        continue;
      }

      upsertOffer(
        db,
        buildBootstrapOffer(
          offer,
          product,
          ingestedAt
        )
      );

      saved += 1;
    }

    return {
      enabled: true,
      databasePath,
      created: true,
      offers:
        saved,
      skipped,
      ingestedAt,
    };
  } finally {
    if (db) {
      closeDatabase(
        db
      );
    }
  }
}


function backupDatabase({
  databasePath =
    getDatabasePath(),
  backupDirectory =
    getBackupDirectory(),
  label = null,
} = {}) {
  const sourcePath =
    path.resolve(
      databasePath
    );

  if (
    !fs.existsSync(
      sourcePath
    )
  ) {
    throw new Error(
      `Database not found: ${sourcePath}`
    );
  }

  const destinationDirectory =
    path.resolve(
      backupDirectory
    );

  fs.mkdirSync(
    destinationDirectory,
    {
      recursive: true,
    }
  );

  const safeLabel =
    String(
      label ||
      new Date()
        .toISOString()
    )
      .replace(
        /[^A-Za-z0-9._-]+/g,
        "-"
      )
      .replace(
        /^-+|-+$/g,
        ""
      ) ||
    "backup";

  const backupPath =
    path.join(
      destinationDirectory,
      `danisua-${safeLabel}.sqlite`
    );

  if (
    fs.existsSync(
      backupPath
    )
  ) {
    fs.unlinkSync(
      backupPath
    );
  }

  const db =
    openDatabase(
      sourcePath
    );

  try {
    db.exec(
      `VACUUM INTO '${escapeSqliteLiteral(
        backupPath
      )}'`
    );
  } finally {
    closeDatabase(
      db
    );
  }

  return {
    databasePath:
      sourcePath,
    backupPath,
    sizeBytes:
      fs.statSync(
        backupPath
      )
        .size,
  };
}


function restoreDatabase({
  backupPath,
  restorePath,
} = {}) {
  if (
    !backupPath ||
    !restorePath
  ) {
    throw new Error(
      "backupPath and restorePath are required"
    );
  }

  const source =
    path.resolve(
      backupPath
    );

  const destination =
    path.resolve(
      restorePath
    );

  if (!fs.existsSync(source)) {
    throw new Error(
      `Backup not found: ${source}`
    );
  }

  fs.mkdirSync(
    path.dirname(
      destination
    ),
    {
      recursive: true,
    }
  );

  fs.copyFileSync(
    source,
    destination
  );

  return {
    backupPath:
      source,
    restorePath:
      destination,
    sizeBytes:
      fs.statSync(
        destination
      )
        .size,
  };
}


function pruneBackups(
  backupDirectory,
  keep = 5
) {
  if (
    !fs.existsSync(
      backupDirectory
    )
  ) {
    return [];
  }

  const files =
    fs.readdirSync(
      backupDirectory
    )
      .filter(
        name =>
          name.endsWith(
            ".sqlite"
          )
      )
      .map(
        name => ({
          name,
          path:
            path.join(
              backupDirectory,
              name
            ),
          mtimeMs:
            fs.statSync(
              path.join(
                backupDirectory,
                name
              )
            )
              .mtimeMs,
        })
      )
      .sort(
        (
          left,
          right
        ) =>
          right.mtimeMs -
          left.mtimeMs
      );

  const removed = [];

  for (
    const file of
    files.slice(
      Math.max(
        0,
        keep
      )
    )
  ) {
    fs.unlinkSync(
      file.path
    );

    removed.push(
      file.name
    );
  }

  return removed;
}


function getRuntimeStorageStatus({
  env = process.env,
} = {}) {
  const databasePath =
    getDatabasePath();

  const backupDirectory =
    getBackupDirectory(
      env
    );

  const databaseExists =
    fs.existsSync(
      databasePath
    );

  const backups =
    fs.existsSync(
      backupDirectory
    )
      ? fs.readdirSync(
          backupDirectory
        )
          .filter(
            name =>
              name.endsWith(
                ".sqlite"
              )
          )
          .map(
            name => ({
              name,
              mtimeMs:
                fs.statSync(
                  path.join(
                    backupDirectory,
                    name
                  )
                )
                  .mtimeMs,
            })
          )
          .sort(
            (
              left,
              right
            ) =>
              right.mtimeMs -
              left.mtimeMs
          )
      : [];

  return {
    databasePath,
    persistentDiskPath:
      databasePath ===
        "/var/data" ||
      databasePath
        .startsWith(
          "/var/data/"
        ),
    databaseExists,
    databaseSizeBytes:
      databaseExists
        ? fs.statSync(
            databasePath
          )
            .size
        : 0,
    backupDirectory,
    backupCount:
      backups.length,
    latestBackup:
      backups[0]
        ?.name ||
      null,
  };
}


function prepareRuntimeStorage({
  env = process.env,
} = {}) {
  const bootstrap =
    bootstrapRuntimeDatabase({
      env,
    });

  let backup = null;

  if (
    readBoolean(
      env
        .DANISUA_DB_BACKUP_ON_START
    ) &&
    fs.existsSync(
      getDatabasePath()
    )
  ) {
    backup =
      backupDatabase({
        databasePath:
          getDatabasePath(),
        backupDirectory:
          getBackupDirectory(
            env
          ),
        label:
          "startup-" +
          new Date()
            .toISOString(),
      });

    pruneBackups(
      getBackupDirectory(
        env
      ),
      5
    );
  }

  return {
    bootstrap,
    backup,
    status:
      getRuntimeStorageStatus({
        env,
      }),
  };
}


module.exports = {
  readBoolean,
  getBackupDirectory,
  buildBootstrapOffer,
  bootstrapRuntimeDatabase,
  backupDatabase,
  restoreDatabase,
  pruneBackups,
  getRuntimeStorageStatus,
  prepareRuntimeStorage,
};
