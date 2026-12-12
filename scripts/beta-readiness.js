process.env.NODE_ENV =
  process.env.NODE_ENV ||
  "production";

const products =
  require("../data/products.json");

const targets =
  require("../data/catalog_targets.smartphones.json");

const sourceRegistry =
  require("../server/sources/registry");

const {
  buildBetaReadiness,
} = require("../server/utils/betaReadiness");


const strict =
  process.argv.includes(
    "--strict"
  );

const closedStrict =
  process.argv.includes(
    "--closed-strict"
  );


async function main() {
  const runtime =
    await sourceRegistry
      .getRuntimeOffersSnapshot({
        limitPerSource:
          2000,
        totalLimit:
          5000,
        betaOnly:
          true,
      });

  const result =
    buildBetaReadiness({
      offers:
        runtime.offers,
      products,
      targets,
      env:
        process.env,
    });

  console.log(
    JSON.stringify(
      {
        generatedAt:
          new Date()
            .toISOString(),
        runtime: {
          offerCount:
            runtime
              .offers
              .length,
          sources:
            sourceRegistry
              .getSourcesStatus(),
          diagnostics:
            runtime
              .diagnostics,
        },
        ...result,
      },
      null,
      2
    )
  );

  if (
    strict &&
    result
      .readyForPublicBeta !==
      true
  ) {
    process.exitCode = 1;
  }

  if (
    closedStrict &&
    result
      .readyForClosedBeta !==
      true
  ) {
    process.exitCode = 1;
  }
}


main()
  .catch(
    error => {
      console.error(
        "BETA READINESS ERROR",
        error
          ?.stack ||
        error
          ?.message ||
        error
      );

      process.exitCode = 1;
    }
  );
