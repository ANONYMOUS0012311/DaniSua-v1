const {
  verifyBatch,
} = require("../../scripts/verify-beta-offers");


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


function record(
  productId,
  store,
  offerId
) {
  return {
    offerId,
    productId,
    store,
    seller:
      store,
    price:
      999,
    shipping:
      0,
    stock:
      true,
    condition:
      "new",
    vatIncluded:
      true,
    url:
      "https://example.com/product",
    image:
      null,
    gtin:
      null,
    variantConfirmed:
      true,
    imageConfirmed:
      true,
    verifiedBy:
      "Dani",
  };
}


function main() {
  const valid = [
    record(
      "apple-iphone-17-256-black",
      "Apple",
      "a1"
    ),
    record(
      "apple-iphone-17-256-black",
      "Unieuro",
      "a2"
    ),
    record(
      "google-pixel-11-256-obsidian",
      "MediaWorld",
      "b1"
    ),
    record(
      "google-pixel-11-256-obsidian",
      "Unieuro",
      "b2"
    ),
    record(
      "samsung-galaxy-s26-256-black",
      "Samsung",
      "c1"
    ),
    record(
      "samsung-galaxy-s26-256-black",
      "Unieuro",
      "c2"
    ),
  ];

  const result =
    verifyBatch(
      valid,
      {
        now:
          new Date(
            "2026-12-28T16:00:00Z"
          ),
      }
    );

  assert(
    result.ok === true,
    `Batch valido rifiutato: ${result.errors.join(", ")}`
  );

  assert(
    result.offerCount ===
      6 &&
    result.productCount ===
      3 &&
    result.publishableOffers
      .length === 6,
    "Batch valido deve produrre 6 offerte pubblicabili su 3 varianti"
  );

  assert(
    result.publishableOffers
      .every(
        offer =>
          offer.observedAt ===
            "2026-12-28T16:00:00.000Z" &&
          offer.pricing
            ?.conditional ===
            false
      ),
    "Tutte le offerte verificate devono ricevere lo stesso observedAt reale"
  );

  const invalid = [
    ...valid,
  ];

  invalid[0] = {
    ...invalid[0],
    shipping:
      null,
  };

  const rejected =
    verifyBatch(
      invalid
    );

  assert(
    rejected.ok ===
      false &&
    rejected.errors.some(
      error =>
        error.includes(
          "shipping"
        )
    ),
    "Shipping UNKNOWN deve bloccare il batch verificato"
  );

  console.log(
    "✅ ASSISTED VERIFICATION — 3 varianti, 2 store, observedAt"
  );
}


try {
  main();
} catch (error) {
  console.error(
    "❌ ASSISTED VERIFICATION",
    error.message
  );

  process.exitCode = 1;
}
