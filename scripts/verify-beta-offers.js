const fs = require("fs");
const path = require("path");

const REQUIRED_FIELDS = [
  "productId",
  "store",
  "seller",
  "price",
  "shipping",
  "stock",
  "condition",
  "vatIncluded",
  "url",
  "variantConfirmed",
  "imageConfirmed",
  "verifiedBy",
];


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


function isHttpUrl(
  value
) {
  try {
    const url =
      new URL(
        String(value || "")
      );

    return (
      url.protocol === "http:" ||
      url.protocol === "https:"
    );
  } catch {
    return false;
  }
}


function validateRecord(
  record,
  index
) {
  const errors = [];

  for (
    const field of
    REQUIRED_FIELDS
  ) {
    if (
      record?.[field] ===
        undefined ||
      record?.[field] ===
        null ||
      record?.[field] ===
        ""
    ) {
      errors.push(
        `record[${index}].${field}_missing`
      );
    }
  }

  if (
    !Number.isFinite(
      Number(
        record?.price
      )
    ) ||
    Number(
      record?.price
    ) < 0
  ) {
    errors.push(
      `record[${index}].invalid_price`
    );
  }

  if (
    !Number.isFinite(
      Number(
        record?.shipping
      )
    ) ||
    Number(
      record?.shipping
    ) < 0
  ) {
    errors.push(
      `record[${index}].shipping_unknown`
    );
  }

  if (
    record?.stock !==
      true
  ) {
    errors.push(
      `record[${index}].stock_not_confirmed`
    );
  }

  if (
    String(
      record?.condition ||
      ""
    )
      .trim()
      .toLowerCase() !==
    "new"
  ) {
    errors.push(
      `record[${index}].condition_not_new`
    );
  }


  if (
    record?.vatIncluded !==
      true
  ) {
    errors.push(
      `record[${index}].vat_not_confirmed`
    );
  }

  if (
    record?.variantConfirmed !==
      true
  ) {
    errors.push(
      `record[${index}].variant_not_confirmed`
    );
  }

  if (
    record?.imageConfirmed !==
      true
  ) {
    errors.push(
      `record[${index}].image_not_confirmed`
    );
  }

  if (
    !isHttpUrl(
      record?.url
    )
  ) {
    errors.push(
      `record[${index}].invalid_url`
    );
  }

  return errors;
}


function buildVerifiedOffer(
  record,
  observedAt
) {
  return {
    id:
      record.offerId ||
      null,
    productId:
      record.productId,
    store:
      record.store,
    seller:
      record.seller,
    offer_price:
      Number(
        record.price
      ),
    shipping_price:
      Number(
        record.shipping
      ),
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
      Boolean(
        record.image
      ) &&
      record.imageConfirmed ===
        true,
    url:
      record.url,
    image:
      record.image ||
      null,
    gtin:
      record.gtin ||
      null,
    observedAt,
    sourceUpdatedAt:
      record.sourceUpdatedAt ||
      null,
    pricing: {
      type:
        "standard",
      conditional:
        false,
      conditions:
        [],
    },
  };
}


function verifyBatch(
  records,
  {
    now = new Date(),
  } = {}
) {
  const source =
    Array.isArray(records)
      ? records
      : [];

  const errors =
    source.flatMap(
      (
        record,
        index
      ) =>
        validateRecord(
          record,
          index
        )
    );

  const uniqueProducts =
    new Set(
      source.map(
        record =>
          record?.productId
      )
    );

  if (
    source.length < 6 ||
    source.length > 9
  ) {
    errors.push(
      "batch_offer_count_must_be_6_to_9"
    );
  }

  if (
    uniqueProducts.size !==
      3
  ) {
    errors.push(
      "batch_must_cover_exactly_3_pilot_variants"
    );
  }

  const storesByProduct =
    new Map();

  for (
    const record of source
  ) {
    if (!record?.productId) {
      continue;
    }

    if (
      !storesByProduct.has(
        record.productId
      )
    ) {
      storesByProduct.set(
        record.productId,
        new Set()
      );
    }

    storesByProduct
      .get(
        record.productId
      )
      .add(
        record.store
      );
  }

  for (
    const [
      productId,
      stores,
    ] of storesByProduct
  ) {
    if (
      stores.size < 2
    ) {
      errors.push(
        `${productId}.requires_2_distinct_stores`
      );
    }
  }

  const observedAt =
    now.toISOString();

  return {
    ok:
      errors.length === 0,
    errors,
    observedAt,
    offerCount:
      source.length,
    productCount:
      uniqueProducts.size,
    publishableOffers:
      errors.length === 0
        ? source.map(
            record =>
              buildVerifiedOffer(
                record,
                observedAt
              )
          )
        : [],
  };
}


function main() {
  const input =
    getArg(
      "--input"
    );

  if (!input) {
    throw new Error(
      "Usage: npm run beta:verify-offers -- --input private-beta/session-offers.json"
    );
  }

  const inputPath =
    path.resolve(
      input
    );

  const records =
    JSON.parse(
      fs.readFileSync(
        inputPath,
        "utf8"
      )
    );

  const result =
    verifyBatch(
      records
    );

  const outputPath =
    path.join(
      path.dirname(
        inputPath
      ),
      "verified-publishable.json"
    );

  if (result.ok) {
    fs.writeFileSync(
      outputPath,
      JSON.stringify(
        result.publishableOffers,
        null,
        2
      ),
      "utf8"
    );
  }

  console.log(
    JSON.stringify(
      {
        ok:
          result.ok,
        observedAt:
          result.observedAt,
        offerCount:
          result.offerCount,
        productCount:
          result.productCount,
        errors:
          result.errors,
        output:
          result.ok
            ? outputPath
            : null,
      },
      null,
      2
    )
  );

  if (!result.ok) {
    process.exitCode = 1;
  }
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
  REQUIRED_FIELDS,
  validateRecord,
  buildVerifiedOffer,
  verifyBatch,
};
