const {
  evaluateOfferEligibility,
} = require("../utils/offerEligibility");

const {
  evaluateOfferReliability,
} = require("../utils/freshness");

const {
  getOfferSelection,
} = require("../utils/rankProducts");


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


function main() {
  const now =
    Date.parse(
      "2026-12-12T10:00:00Z"
    );

  const freshAt =
    "2026-12-12T09:30:00Z";

  const staleAt =
    "2026-12-12T01:00:00Z";

  const base = {
    id:
      "offer-base",
    offer_price:
      700,
    shipping_price:
      0,
    stock:
      true,
    url:
      "https://example.com/product",
    condition:
      "new",
    vatIncluded:
      true,
    variantVerified:
      true,
    observedAt:
      freshAt,
    pricing: {
      conditional:
        false,
    },
    trust: {
      betaEligible:
        true,
    },
  };


  // observedAt deve avere priorità su ingestedAt
  const staleObserved =
    evaluateOfferReliability(
      {
        ...base,
        observedAt:
          staleAt,
        ingestedAt:
          freshAt,
      },
      {
        now,
      }
    );

  assert(
    staleObserved.status ===
      "stale",
    "ingestedAt recente non deve rendere fresh un observedAt vecchio"
  );


  // compatibilità legacy
  const legacy =
    evaluateOfferReliability(
      {
        ...base,
        observedAt:
          null,
        verifiedAt:
          freshAt,
      },
      {
        now,
      }
    );

  assert(
    legacy.status ===
      "fresh",
    "verifiedAt legacy deve restare compatibile durante la transizione"
  );


  // offerta pienamente eleggibile
  const eligible =
    evaluateOfferEligibility(
      base,
      {
        now,
      }
    );

  assert(
    eligible.displayEligible ===
      true &&
    eligible.clickEligible ===
      true &&
    eligible.compareEligible ===
      true &&
    eligible.recommendationEligible ===
      true &&
    eligible.bestOfferEligible ===
      true,
    "Offerta fresh, trusted, in stock e con shipping noto deve essere pienamente eleggibile"
  );


  // shipping UNKNOWN
  const unknownShipping =
    evaluateOfferEligibility(
      {
        ...base,
        shipping_price:
          null,
      },
      {
        now,
      }
    );

  assert(
    unknownShipping.displayEligible ===
      true &&
    unknownShipping.clickEligible ===
      true &&
    unknownShipping.compareEligible ===
      false &&
    unknownShipping.recommendationEligible ===
      false &&
    unknownShipping.bestOfferEligible ===
      false &&
    unknownShipping.reasons.includes(
      "shipping_unknown"
    ),
    "Shipping sconosciuta deve essere visibile/cliccabile ma mai comparabile o bestOffer"
  );


  // condizionale
  const conditional =
    evaluateOfferEligibility(
      {
        ...base,
        pricing: {
          conditional:
            true,
        },
      },
      {
        now,
      }
    );

  assert(
    conditional.bestOfferEligible ===
      false &&
    conditional.reasons.includes(
      "conditional_price"
    ),
    "Prezzo condizionato non deve essere bestOffer"
  );


  // stale
  const stale =
    evaluateOfferEligibility(
      {
        ...base,
        observedAt:
          staleAt,
      },
      {
        now,
      }
    );

  assert(
    stale.displayEligible ===
      true &&
    stale.bestOfferEligible ===
      false &&
    stale.reasons.includes(
      "not_fresh"
    ),
    "Offerta stale può restare visibile ma non raccomandabile"
  );


  // variante non verificata
  const unverifiedVariant =
    evaluateOfferEligibility(
      {
        ...base,
        variantVerified:
          false,
      },
      {
        now,
      }
    );

  assert(
    unverifiedVariant.bestOfferEligible ===
      false &&
    unverifiedVariant.reasons.includes(
      "variant_not_verified"
    ),
    "Variante non verificata non deve essere bestOffer nella beta stretta"
  );


  // VAT UNKNOWN
  const unknownVat =
    evaluateOfferEligibility(
      {
        ...base,
        vatIncluded:
          null,
      },
      {
        now,
      }
    );

  assert(
    unknownVat.bestOfferEligible ===
      false &&
    unknownVat.reasons.includes(
      "vat_unknown"
    ),
    "IVA UNKNOWN non deve essere bestOffer nella beta stretta"
  );


  // condition UNKNOWN
  const unknownCondition =
    evaluateOfferEligibility(
      {
        ...base,
        condition:
          null,
      },
      {
        now,
      }
    );

  assert(
    unknownCondition.bestOfferEligible ===
      false &&
    unknownCondition.reasons.includes(
      "condition_unknown"
    ),
    "Condition UNKNOWN non deve essere bestOffer nella beta stretta"
  );


  // out of stock
  const unavailable =
    evaluateOfferEligibility(
      {
        ...base,
        stock:
          false,
      },
      {
        now,
      }
    );

  assert(
    unavailable.bestOfferEligible ===
      false &&
    unavailable.reasons.includes(
      "out_of_stock"
    ),
    "Out of stock non deve essere bestOffer"
  );


  // seller/store non verificato
  const untrusted =
    evaluateOfferEligibility(
      {
        ...base,
        trust: {
          betaEligible:
            false,
        },
      },
      {
        now,
      }
    );

  assert(
    untrusted.bestOfferEligible ===
      false &&
    untrusted.reasons.includes(
      "unverified_seller_or_store"
    ),
    "Seller/store non verificato non deve essere bestOffer"
  );


  // needs review / outlier hook
  const needsReview =
    evaluateOfferEligibility(
      {
        ...base,
        needsReview:
          true,
      },
      {
        now,
      }
    );

  assert(
    needsReview.bestOfferEligible ===
      false &&
    needsReview.reasons.includes(
      "needs_review"
    ),
    "Offerta needs_review non deve essere bestOffer"
  );


  // known shipping deve battere UNKNOWN nel runtime beta stretto
  const knownOffer = {
    ...base,
    id:
      "known-total",
    offer_price:
      100,
    shipping_price:
      0,
  };

  knownOffer.eligibility =
    evaluateOfferEligibility(
      knownOffer,
      {
        now,
      }
    );

  const unknownOffer = {
    ...base,
    id:
      "unknown-shipping",
    offer_price:
      90,
    shipping_price:
      null,
  };

  unknownOffer.eligibility =
    evaluateOfferEligibility(
      unknownOffer,
      {
        now,
      }
    );

  const selection =
    getOfferSelection([
      knownOffer,
      unknownOffer,
    ]);

  assert(
    selection.bestOffer
      ?.id ===
      "known-total" &&
    selection.finalCost ===
      100 &&
    selection.confirmedFinalCost ===
      true,
    "€100 finali devono battere €90 con shipping sconosciuta nel gate beta"
  );


  // tutte UNKNOWN => nessuna bestOffer nel gate beta
  const unknownA = {
    ...base,
    id:
      "unknown-a",
    offer_price:
      90,
    shipping_price:
      null,
  };

  unknownA.eligibility =
    evaluateOfferEligibility(
      unknownA,
      {
        now,
      }
    );

  const unknownB = {
    ...base,
    id:
      "unknown-b",
    offer_price:
      95,
    shipping_price:
      null,
  };

  unknownB.eligibility =
    evaluateOfferEligibility(
      unknownB,
      {
        now,
      }
    );

  const noFinalCost =
    getOfferSelection([
      unknownA,
      unknownB,
    ]);

  assert(
    noFinalCost.bestOffer ===
      null,
    "Se tutte le spedizioni sono sconosciute non deve esistere bestOffer nel gate beta"
  );


  console.log(
    "✅ OFFER ELIGIBILITY — central beta gate"
  );
}


try {
  main();
} catch (error) {
  console.error(
    "❌ OFFER ELIGIBILITY",
    error.message
  );

  process.exitCode = 1;
}
