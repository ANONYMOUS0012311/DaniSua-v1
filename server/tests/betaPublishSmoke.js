const {
  applyVerifiedOffers,
} = require("../../scripts/publish-verified-beta-offers");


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


function verified(
  id,
  productId,
  store
) {
  return {
    id,
    productId,
    store,
    seller:
      store,
    offer_price:
      999,
    shipping_price:
      0,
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
      false,
    url:
      "https://example.com/product",
    image:
      null,
    gtin:
      null,
    observedAt:
      "2026-12-28T16:00:00.000Z",
    sourceUpdatedAt:
      null,
    pricing: {
      type:
        "standard",
      conditional:
        false,
      conditions: [],
    },
  };
}


function main() {
  const ids = [
    [
      "a1",
      "apple-iphone-17-256-black",
      "Apple",
    ],
    [
      "a2",
      "apple-iphone-17-256-black",
      "Unieuro",
    ],
    [
      "b1",
      "google-pixel-11-256-obsidian",
      "MediaWorld",
    ],
    [
      "b2",
      "google-pixel-11-256-obsidian",
      "Unieuro",
    ],
    [
      "c1",
      "samsung-galaxy-s26-256-black",
      "Apple",
    ],
    [
      "c2",
      "samsung-galaxy-s26-256-black",
      "MediaWorld",
    ],
  ];

  const current =
    ids.map(
      ([id, productId, store]) => ({
        id,
        productId,
        store,
        seller:
          store,
        offer_price:
          1200,
        shipping_price:
          null,
        stock:
          true,
        url:
          "https://old.example.com",
        pricing: {
          type:
            "standard",
          conditional:
            false,
          conditions: [],
          paymentOptions: [],
        },
      })
    );

  const checked =
    ids.map(
      ([id, productId, store]) =>
        verified(
          id,
          productId,
          store
        )
    );

  const result =
    applyVerifiedOffers(
      current,
      checked
    );

  assert(
    result.updated ===
      6,
    "Devono essere aggiornate esattamente le 6 offerte verificate"
  );

  assert(
    result.offers.every(
      offer =>
        offer.observedAt ===
          "2026-12-28T16:00:00.000Z" &&
        offer.vatIncluded ===
          true &&
        offer.shipping_price ===
          0 &&
        offer.pricing
          ?.conditional ===
          false
    ),
    "Il publish deve trasferire solo dati beta verificati e sanitizzati"
  );

  let rejected = false;

  try {
    applyVerifiedOffers(
      current,
      [
        ...checked.slice(
          0,
          5
        ),
        verified(
          "unknown",
          "samsung-galaxy-s26-256-black",
          "Other"
        ),
      ]
    );
  } catch {
    rejected = true;
  }

  assert(
    rejected,
    "Un offer id non presente nel file produzione deve bloccare il publish"
  );

  console.log(
    "✅ BETA PUBLISH — verified offer bridge"
  );
}


try {
  main();
} catch (error) {
  console.error(
    "❌ BETA PUBLISH",
    error.message
  );

  process.exitCode = 1;
}
