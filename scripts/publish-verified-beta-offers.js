const fs = require("fs");
const path = require("path");

const {
  BETA_PILOT_PRODUCT_IDS,
} = require("../server/utils/betaSurface");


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


function ensureVerifiedBatch(
  verified
) {
  if (
    !Array.isArray(
      verified
    ) ||
    verified.length < 6 ||
    verified.length > 9
  ) {
    throw new Error(
      "Verified batch must contain 6 to 9 offers"
    );
  }

  const allowed =
    new Set(
      BETA_PILOT_PRODUCT_IDS
    );

  const products =
    new Set();

  for (
    const offer of verified
  ) {
    if (
      !allowed.has(
        offer?.productId
      )
    ) {
      throw new Error(
        `Offer outside beta allowlist: ${offer?.productId || "unknown"}`
      );
    }

    if (
      !offer?.id
    ) {
      throw new Error(
        "Every verified offer needs an existing offer id before publish"
      );
    }

    if (
      offer.stock !== true ||
      offer.condition !==
        "new" ||
      offer.vatIncluded !==
        true ||
      offer.variantVerified !==
        true ||
      offer.pricing
        ?.conditional !==
        false ||
      !Number.isFinite(
        offer.offer_price
      ) ||
      !Number.isFinite(
        offer.shipping_price
      )
    ) {
      throw new Error(
        `Verified offer is not publishable: ${offer.id}`
      );
    }

    products.add(
      offer.productId
    );
  }

  if (
    products.size !== 3
  ) {
    throw new Error(
      "Verified batch must cover exactly 3 beta pilot variants"
    );
  }
}


function applyVerifiedOffers(
  currentOffers,
  verifiedOffers
) {
  ensureVerifiedBatch(
    verifiedOffers
  );

  const verifiedById =
    new Map(
      verifiedOffers.map(
        offer => [
          offer.id,
          offer,
        ]
      )
    );

  const currentIds =
    new Set(
      currentOffers.map(
        offer =>
          offer.id
      )
    );

  for (
    const id of
    verifiedById.keys()
  ) {
    if (
      !currentIds.has(
        id
      )
    ) {
      throw new Error(
        `Verified offer id not found in production file: ${id}`
      );
    }
  }

  let updated = 0;

  const next =
    currentOffers.map(
      offer => {
        const verified =
          verifiedById.get(
            offer.id
          );

        if (!verified) {
          return offer;
        }

        if (
          offer.productId !==
            verified.productId
        ) {
          throw new Error(
            `Product mismatch for ${offer.id}`
          );
        }

        updated += 1;

        return {
          ...offer,
          store:
            verified.store,
          seller:
            verified.seller,
          offer_price:
            verified.offer_price,
          shipping_price:
            verified.shipping_price,
          currency:
            "EUR",
          stock:
            true,
          condition:
            "new",
          vatIncluded:
            true,
          variantVerified:
            true,
          imageVerified:
            verified.imageVerified ===
              true,
          url:
            verified.url,
          image:
            verified.image ||
            offer.image ||
            null,
          gtin:
            verified.gtin ||
            offer.gtin ||
            null,
          observedAt:
            verified.observedAt,
          sourceUpdatedAt:
            verified.sourceUpdatedAt ||
            null,
          pricing: {
            type:
              "standard",
            conditional:
              false,
            conditions:
              [],
            paymentOptions:
              offer.pricing
                ?.paymentOptions ||
              [],
          },
        };
      }
    );

  return {
    updated,
    offers:
      next,
  };
}


function main() {
  const input =
    getArg(
      "--input"
    );

  const target =
    getArg(
      "--target"
    ) ||
    path.join(
      __dirname,
      "..",
      "data",
      "offers.real.json"
    );

  const apply =
    process.argv.includes(
      "--apply"
    );

  if (!input) {
    throw new Error(
      "Usage: npm run beta:publish-verified -- --input private-beta/verified-publishable.json [--target data/offers.real.json] [--apply]"
    );
  }

  const inputPath =
    path.resolve(
      input
    );

  const targetPath =
    path.resolve(
      target
    );

  const verified =
    JSON.parse(
      fs.readFileSync(
        inputPath,
        "utf8"
      )
    );

  const current =
    JSON.parse(
      fs.readFileSync(
        targetPath,
        "utf8"
      )
    );

  const result =
    applyVerifiedOffers(
      current,
      verified
    );

  const summary = {
    ok:
      true,
    mode:
      apply
        ? "apply"
        : "dry-run",
    target:
      targetPath,
    verifiedOffers:
      verified.length,
    updated:
      result.updated,
  };

  if (apply) {
    const backupPath =
      `${targetPath}.before-beta-publish`;

    fs.copyFileSync(
      targetPath,
      backupPath
    );

    fs.writeFileSync(
      targetPath,
      JSON.stringify(
        result.offers,
        null,
        2
      ) + "\n",
      "utf8"
    );

    summary.backup =
      backupPath;
  }

  console.log(
    JSON.stringify(
      summary,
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
  ensureVerifiedBatch,
  applyVerifiedOffers,
};
