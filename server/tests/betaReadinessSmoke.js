const {
  buildBetaReadiness,
  buildBetaHealthSnapshot,
} = require("../utils/betaReadiness");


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


function buildOffer({
  id,
  productId,
  store,
  observedAt,
  shipping = 0,
  condition = "new",
  stock = true,
}) {
  return {
    id,
    productId,
    store,
    seller:
      store,
    offer_price:
      900,
    shipping_price:
      shipping,
    currency:
      "EUR",
    stock,
    condition,
    url:
      `https://example.com/${id}`,
    observedAt,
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
  const now =
    Date.parse(
      "2026-12-12T10:00:00Z"
    );

  const observedAt =
    "2026-12-12T09:30:00Z";

  const pilotIds = [
    "pilot-a",
    "pilot-b",
    "pilot-c",
  ];

  const products =
    pilotIds.map(
      (
        id,
        index
      ) => ({
        id,
        familyId:
          `family-${index}`,
        title:
          `Pilot ${index}`,
      })
    );

  const targets = {
    families:
      products.map(
        product => ({
          familyId:
            product.familyId,
          familyName:
            product.title,
          priority:
            "P0",
          minimumStores:
            2,
        })
      ),
  };

  const offers = [];

  for (
    const productId of
    pilotIds
  ) {
    for (
      const store of
      [
        "Store A",
        "Store B",
      ]
    ) {
      offers.push(
        buildOffer({
          id:
            `${productId}-${store}`,
          productId,
          store,
          observedAt,
        })
      );
    }
  }

  const env = {
    BETA_MODE:
      "true",
    BETA_KILL_SWITCH:
      "false",
    BETA_ALLOWLIST:
      pilotIds.join(","),
    AWIN_SYNC_ENABLED:
      "false",
  };

  const ready =
    buildBetaReadiness(
      {
        products,
        targets,
        offers,
        env,
      },
      {
        now,
      }
    );

  assert(
    ready
      .readyForClosedBeta ===
      true &&
    ready
      .summary
      .pilotVariantsReady ===
      3 &&
    ready
      .blockers
      .length ===
      0,
    "Tre varianti esatte con due store eleggibili devono passare il gate chiuso"
  );


  const unknownShipping =
    buildBetaReadiness(
      {
        products,
        targets,
        offers:
          offers.map(
            offer =>
              offer.productId ===
                "pilot-a" &&
              offer.store ===
                "Store B"
                ? {
                    ...offer,
                    shipping_price:
                      null,
                  }
                : offer
          ),
        env,
      },
      {
        now,
      }
    );

  assert(
    unknownShipping
      .readyForClosedBeta ===
      false &&
    unknownShipping
      .blockers
      .some(
        blocker =>
          blocker.productId ===
            "pilot-a" &&
          blocker
            .rejectedReasons
            ?.shipping_unknown ===
            1
      ),
    "Shipping UNKNOWN deve bloccare la seconda offerta comparabile della variante"
  );


  const unknownCondition =
    buildBetaReadiness(
      {
        products,
        targets,
        offers:
          offers.map(
            offer =>
              offer.productId ===
                "pilot-b" &&
              offer.store ===
                "Store B"
                ? {
                    ...offer,
                    condition:
                      undefined,
                  }
                : offer
          ),
        env,
      },
      {
        now,
      }
    );

  assert(
    unknownCondition
      .readyForClosedBeta ===
      false &&
    unknownCondition
      .blockers
      .some(
        blocker =>
          blocker.productId ===
            "pilot-b" &&
          blocker
            .rejectedReasons
            ?.condition_unknown ===
            1
      ),
    "Condition assente deve bloccare il gate della variante"
  );


  const stale =
    buildBetaReadiness(
      {
        products,
        targets,
        offers:
          offers.map(
            offer =>
              offer.productId ===
                "pilot-c"
                ? {
                    ...offer,
                    observedAt:
                      "2026-12-12T01:00:00Z",
                  }
                : offer
          ),
        env,
      },
      {
        now,
      }
    );

  assert(
    stale
      .readyForClosedBeta ===
      false &&
    stale
      .blockers
      .some(
        blocker =>
          blocker.productId ===
            "pilot-c" &&
          blocker
            .rejectedReasons
            ?.not_fresh ===
            2
      ),
    "Offerte stale non devono contare per il gate ready-to-test"
  );


  const wrongAllowlist =
    buildBetaReadiness(
      {
        products,
        targets,
        offers,
        env: {
          ...env,
          BETA_ALLOWLIST:
            "pilot-a,pilot-b",
        },
      },
      {
        now,
      }
    );

  assert(
    wrongAllowlist
      .readyForClosedBeta ===
      false &&
    wrongAllowlist
      .configurationBlockers
      .includes(
        "beta_allowlist_must_have_exactly_3_variants"
      ),
    "Il gate chiuso richiede esattamente tre varianti pilota"
  );


  const killed =
    buildBetaReadiness(
      {
        products,
        targets,
        offers,
        env: {
          ...env,
          BETA_KILL_SWITCH:
            "true",
        },
      },
      {
        now,
      }
    );

  assert(
    killed
      .readyForClosedBeta ===
      false &&
    killed
      .configurationBlockers
      .includes(
        "kill_switch_enabled"
      ),
    "Kill switch attivo deve rendere il prodotto non pronto"
  );


  const health =
    buildBetaHealthSnapshot(
      unknownCondition
    );

  assert(
    health
      .readyForClosedBeta ===
      false &&
    health
      .beta
      .allowlistCount ===
      3 &&
    health
      .summary
      .pilotVariantsBlocked ===
      1 &&
    health
      .blockers[0]
      ?.rejectedReasons
      ?.condition_unknown ===
      1,
    "Health deve esporre lo stesso blocker del gate senza duplicare logica"
  );


  console.log(
    "✅ BETA READINESS — exact variants + central eligibility gate"
  );
}


try {
  main();
} catch (error) {
  console.error(
    "❌ BETA READINESS",
    error.message
  );

  process.exitCode = 1;
}
