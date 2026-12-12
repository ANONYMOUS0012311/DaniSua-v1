const {
  applyPriceAnomalyPolicy,
} = require("../utils/priceAnomaly");

const {
  evaluateOfferEligibility,
} = require("../utils/offerEligibility");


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


function offer(
  id,
  price,
  shipping = 0
) {
  return {
    id,
    productId:
      "pilot-product",
    offer_price:
      price,
    shipping_price:
      shipping,
    stock:
      true,
    condition:
      "new",
    vatIncluded:
      true,
    variantVerified:
      true,
    url:
      "https://example.com/product",
    observedAt:
      "2026-12-12T10:00:00Z",
    pricing: {
      conditional:
        false,
    },
    trust: {
      betaEligible:
        true,
    },
  };
}


function main() {
  const evaluated =
    applyPriceAnomalyPolicy([
      offer(
        "normal-a",
        790
      ),
      offer(
        "normal-b",
        800
      ),
      offer(
        "normal-c",
        810
      ),
      offer(
        "outlier-low",
        299
      ),
    ]);

  const outlier =
    evaluated.find(
      item =>
        item.id ===
        "outlier-low"
    );

  assert(
    outlier
      ?.needsReview ===
      true &&
    outlier
      ?.anomaly
      ?.reason ===
      "price_outlier",
    "299 € rispetto a ~800 € deve essere needs_review"
  );

  const normal =
    evaluated.find(
      item =>
        item.id ===
        "normal-b"
    );

  assert(
    normal
      ?.needsReview !==
      true,
    "Prezzo vicino alla mediana non deve essere quarantinato"
  );

  const gate =
    evaluateOfferEligibility(
      outlier,
      {
        now:
          Date.parse(
            "2026-12-12T10:30:00Z"
          ),
      }
    );

  assert(
    gate.bestOfferEligible ===
      false &&
    gate.reasons.includes(
      "needs_review"
    ),
    "Outlier needs_review non deve mai essere bestOffer"
  );

  const tooFew =
    applyPriceAnomalyPolicy([
      offer(
        "a",
        800
      ),
      offer(
        "b",
        299
      ),
    ]);

  assert(
    tooFew.every(
      item =>
        item.needsReview !==
        true
    ),
    "Con meno di 3 offerte comparabili non inventiamo un outlier statistico"
  );

  console.log(
    "✅ PRICE ANOMALY — median outlier quarantine"
  );
}


try {
  main();
} catch (error) {
  console.error(
    "❌ PRICE ANOMALY",
    error.message
  );

  process.exitCode = 1;
}
