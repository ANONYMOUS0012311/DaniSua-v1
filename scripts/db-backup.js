const {
  backupDatabase,
} = require("../server/db/runtimeStorage");

const {
  getDatabasePath,
} = require("../server/sources/database");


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


try {
  const result =
    backupDatabase({
      databasePath:
        getArg(
          "--db"
        ) ||
        getDatabasePath(),
      backupDirectory:
        getArg(
          "--out"
        ) ||
        undefined,
      label:
        getArg(
          "--label"
        ) ||
        undefined,
    });

  console.log(
    JSON.stringify(
      {
        ok: true,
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
}
