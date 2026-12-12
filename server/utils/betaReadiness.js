const {
  DEFAULT_FRESH_HOURS,
  DEFAULT_REVIEW_HOURS,
} = require("./freshness");

const {
  evaluateOfferEligibility,
} = require("./offerEligibility");

const {
  getBetaConfig,
} = require("./betaMode");


const DEFAULT_CLOSED_BETA_MIN_READY_VARIANTS =
  3;

const DEFAULT_CLOSED_BETA_MIN_FINAL_COST_STORES =
  2;


function isKnownShipping(
  offer
) {
  return (
    typeof offer
      ?.shipping_price ===
      "number" &&
    Number.isFinite(
      offer.shipping_price
    ) &&
    offer.shipping_price >= 0
  );
}


function isStandardOffer(
  offer,
  options = {}
) {
  if (
    !offer ||
    offer.currency !== "EUR"
  ) {
    return false;
  }

  return evaluateOfferEligibility(
    offer,
    options
  )
    .bestOfferEligible ===
    true;
}


function uniqueStores(
  offers
) {
  return [
    ...new Set(
      (
        Array.isArray(
          offers
        )
          ? offers
          : []
      )
        .map(
          offer =>
            offer?.store
        )
        .filter(Boolean)
    ),
  ].sort();
}


function readAutomationState(
  env = {}
) {
  const advertiserIds =
    String(
      env
        ?.AWIN_ADVERTISER_IDS ||
      ""
    )
      .split(",")
      .map(
        value =>
          value.trim()
      )
      .filter(Boolean);

  const enabled =
    String(
      env
        ?.AWIN_SYNC_ENABLED ||
      ""
    )
      .trim()
      .toLowerCase() ===
    "true";

  const credentialsConfigured =
    Boolean(
      String(
        env
          ?.AWIN_PUBLISHER_ID ||
        ""
      ).trim() &&
      String(
        env
          ?.AWIN_DATAFEED_KEY ||
        ""
      ).trim()
    );

  return {
    enabled,
    credentialsConfigured,
    advertiserCount:
      advertiserIds.length,
    allowlistConfigured:
      advertiserIds.length > 0,
    ready:
      enabled &&
      credentialsConfigured &&
      advertiserIds.length > 0,
  };
}


function evaluateOfferForReadiness(
  offer,
  {
    now,
    freshHours,
    reviewHours,
  }
) {
  const eligibility =
    evaluateOfferEligibility(
      offer,
      {
        now,
        freshHours,
        reviewHours,
        requireTrust: true,
        requireKnownStock: true,
        requireFreshness: true,
        requireKnownShipping: true,
      }
    );

  const currencyEligible =
    offer?.currency ===
    "EUR";

  return {
    offer,
    eligibility,
    eligible:
      currencyEligible &&
      eligibility
        .bestOfferEligible ===
      true,
    currencyEligible,
  };
}


function buildFamilyRows(
  {
    offers,
    products,
    targets,
  },
  evaluationOptions
) {
  const productById =
    new Map(
      products.map(
        product => [
          product.id,
          product,
        ]
      )
    );

  return (
    Array.isArray(
      targets?.families
    )
      ? targets.families
      : []
  )
    .map(
      target => {
        const familyOffers =
          offers.filter(
            offer =>
              productById
                .get(
                  offer
                    ?.productId
                )
                ?.familyId ===
              target.familyId
          );

        const evaluated =
          familyOffers.map(
            offer =>
              evaluateOfferForReadiness(
                offer,
                evaluationOptions
              )
          );

        const eligibleOffers =
          evaluated
            .filter(
              row =>
                row.eligible
            )
            .map(
              row =>
                row.offer
            );

        const stores =
          uniqueStores(
            eligibleOffers
          );

        const minimumStores =
          Number.isInteger(
            target.minimumStores
          ) &&
          target.minimumStores > 0
            ? target.minimumStores
            : 1;

        return {
          familyId:
            target.familyId,
          familyName:
            target.familyName ||
            target.familyId,
          priority:
            target.priority ||
            null,
          betaTier:
            target.betaTier ||
            null,
          minimumStores,
          offers:
            familyOffers.length,
          eligibleOffers:
            eligibleOffers.length,
          eligibleStores:
            stores,
          eligibleStoreCount:
            stores.length,
          missingEligibleStores:
            Math.max(
              0,
              minimumStores -
              stores.length
            ),
          ready:
            stores.length >=
            minimumStores,
        };
      }
    );
}


function buildPilotVariantRows(
  {
    offers,
    products,
    betaConfig,
  },
  evaluationOptions
) {
  const productById =
    new Map(
      products.map(
        product => [
          product.id,
          product,
        ]
      )
    );

  return betaConfig
    .allowlist
    .map(
      productId => {
        const product =
          productById.get(
            productId
          ) ||
          null;

        const variantOffers =
          offers.filter(
            offer =>
              offer?.productId ===
              productId
          );

        const evaluated =
          variantOffers.map(
            offer =>
              evaluateOfferForReadiness(
                offer,
                evaluationOptions
              )
          );

        const eligibleOffers =
          evaluated
            .filter(
              row =>
                row.eligible
            )
            .map(
              row =>
                row.offer
            );

        const eligibleStores =
          uniqueStores(
            eligibleOffers
          );

        const rejectedReasons =
          {};

        for (
          const row of
          evaluated
        ) {
          if (row.eligible) {
            continue;
          }

          const reasons =
            [
              ...(
                row
                  .eligibility
                  ?.reasons ||
                []
              ),
              ...(
                row.currencyEligible
                  ? []
                  : [
                      "currency_not_eur",
                    ]
              ),
            ];

          for (
            const reason of
            reasons
          ) {
            rejectedReasons[
              reason
            ] =
              (
                rejectedReasons[
                  reason
                ] ||
                0
              ) +
              1;
          }
        }

        return {
          productId,
          familyId:
            product
              ?.familyId ||
            null,
          title:
            product
              ?.title ||
            productId,
          productExists:
            Boolean(
              product
            ),
          requiredStores:
            DEFAULT_CLOSED_BETA_MIN_FINAL_COST_STORES,
          offers:
            variantOffers.length,
          eligibleOffers:
            eligibleOffers.length,
          eligibleStores,
          eligibleStoreCount:
            eligibleStores.length,
          missingEligibleStores:
            Math.max(
              0,
              DEFAULT_CLOSED_BETA_MIN_FINAL_COST_STORES -
              eligibleStores.length
            ),
          rejectedReasons,
          ready:
            Boolean(
              product
            ) &&
            eligibleStores.length >=
              DEFAULT_CLOSED_BETA_MIN_FINAL_COST_STORES,
        };
      }
    );
}


function buildBetaReadiness(
  {
    offers = [],
    products = [],
    targets = {},
    env = {},
  } = {},
  {
    now = Date.now(),
    freshHours =
      DEFAULT_FRESH_HOURS,
    reviewHours =
      DEFAULT_REVIEW_HOURS,
  } = {}
) {
  const safeOffers =
    Array.isArray(
      offers
    )
      ? offers
      : [];

  const safeProducts =
    Array.isArray(
      products
    )
      ? products
      : [];

  const evaluationOptions = {
    now,
    freshHours,
    reviewHours,
  };

  const betaConfig =
    getBetaConfig(
      env
    );

  const familyRows =
    buildFamilyRows(
      {
        offers:
          safeOffers,
        products:
          safeProducts,
        targets,
      },
      evaluationOptions
    );

  const p0 =
    familyRows.filter(
      row =>
        row.priority ===
        "P0"
    );

  const p0Ready =
    p0.filter(
      row =>
        row.ready
    );

  const pilotVariants =
    buildPilotVariantRows(
      {
        offers:
          safeOffers,
        products:
          safeProducts,
        betaConfig,
      },
      evaluationOptions
    );

  const pilotVariantsReady =
    pilotVariants.filter(
      row =>
        row.ready
    );

  const exactPilotCountReady =
    betaConfig
      .allowlist
      .length ===
    DEFAULT_CLOSED_BETA_MIN_READY_VARIANTS;

  const closedBetaDataReady =
    betaConfig
      .modeEnabled &&
    !betaConfig
      .killSwitchEnabled &&
    exactPilotCountReady &&
    pilotVariantsReady
      .length ===
      DEFAULT_CLOSED_BETA_MIN_READY_VARIANTS;

  const pilotBlockers =
    pilotVariants
      .filter(
        row =>
          !row.ready
      )
      .map(
        row => ({
          productId:
            row.productId,
          title:
            row.title,
          productExists:
            row.productExists,
          missingEligibleStores:
            row
              .missingEligibleStores,
          eligibleStores:
            row
              .eligibleStores,
          rejectedReasons:
            row
              .rejectedReasons,
        })
      );

  const configurationBlockers =
    [];

  if (
    !betaConfig.modeEnabled
  ) {
    configurationBlockers.push(
      "beta_mode_disabled"
    );
  }

  if (
    betaConfig.killSwitchEnabled
  ) {
    configurationBlockers.push(
      "kill_switch_enabled"
    );
  }

  if (
    !exactPilotCountReady
  ) {
    configurationBlockers.push(
      "beta_allowlist_must_have_exactly_3_variants"
    );
  }

  const automation =
    readAutomationState(
      env
    );

  return {
    readyForClosedBeta:
      closedBetaDataReady,

    closedBetaDataReady,

    readyForPublicBeta:
      p0.length > 0 &&
      p0Ready.length ===
        p0.length &&
      automation.ready,

    dataReady:
      p0.length > 0 &&
      p0Ready.length ===
        p0.length,

    beta: {
      modeEnabled:
        betaConfig
          .modeEnabled,
      killSwitchEnabled:
        betaConfig
          .killSwitchEnabled,
      allowlistConfigured:
        betaConfig
          .allowlistConfigured,
      allowlistCount:
        betaConfig
          .allowlist
          .length,
      expectedPilotVariants:
        DEFAULT_CLOSED_BETA_MIN_READY_VARIANTS,
      surfaceOpen:
        betaConfig
          .surfaceOpen,
    },

    automation,

    policy: {
      freshHours,
      reviewHours,
      marketCurrency:
        "EUR",
      finalCostRequiresKnownShipping:
        true,
      conditionRequiresExplicitNew:
        true,
      closedBeta: {
        exactPilotVariants:
          DEFAULT_CLOSED_BETA_MIN_READY_VARIANTS,
        minimumFinalCostStoresPerVariant:
          DEFAULT_CLOSED_BETA_MIN_FINAL_COST_STORES,
        automationRequired:
          false,
      },
    },

    summary: {
      targetFamilies:
        familyRows.length,
      p0Families:
        p0.length,
      p0Ready:
        p0Ready.length,
      p0Blocked:
        p0.length -
        p0Ready.length,
      pilotVariants:
        pilotVariants.length,
      pilotVariantsReady:
        pilotVariantsReady.length,
      pilotVariantsBlocked:
        pilotVariants.length -
        pilotVariantsReady.length,
      automationReady:
        automation.ready,
    },

    configurationBlockers,
    blockers:
      pilotBlockers,
    pilotVariants,
    families:
      familyRows,
  };
}


function buildBetaHealthSnapshot(
  readiness
) {
  const safe =
    readiness &&
    typeof readiness ===
      "object"
      ? readiness
      : {};

  const blockers =
    Array.isArray(
      safe.blockers
    )
      ? safe.blockers
      : [];

  return {
    readyForClosedBeta:
      safe
        .readyForClosedBeta ===
      true,
    closedBetaDataReady:
      safe
        .closedBetaDataReady ===
      true,
    readyForPublicBeta:
      safe
        .readyForPublicBeta ===
      true,
    dataReady:
      safe.dataReady ===
      true,
    automationReady:
      safe
        .automation
        ?.ready ===
      true,
    beta: {
      modeEnabled:
        safe
          .beta
          ?.modeEnabled ===
        true,
      killSwitchEnabled:
        safe
          .beta
          ?.killSwitchEnabled ===
        true,
      allowlistConfigured:
        safe
          .beta
          ?.allowlistConfigured ===
        true,
      allowlistCount:
        Number(
          safe
            .beta
            ?.allowlistCount ||
          0
        ),
      expectedPilotVariants:
        Number(
          safe
            .beta
            ?.expectedPilotVariants ||
          DEFAULT_CLOSED_BETA_MIN_READY_VARIANTS
        ),
      surfaceOpen:
        safe
          .beta
          ?.surfaceOpen ===
        true,
    },
    summary: {
      p0Families:
        Number(
          safe
            .summary
            ?.p0Families ||
          0
        ),
      p0Ready:
        Number(
          safe
            .summary
            ?.p0Ready ||
          0
        ),
      p0Blocked:
        Number(
          safe
            .summary
            ?.p0Blocked ||
          0
        ),
      pilotVariants:
        Number(
          safe
            .summary
            ?.pilotVariants ||
          0
        ),
      pilotVariantsReady:
        Number(
          safe
            .summary
            ?.pilotVariantsReady ||
          0
        ),
      pilotVariantsBlocked:
        Number(
          safe
            .summary
            ?.pilotVariantsBlocked ||
          0
        ),
    },
    configurationBlockers:
      Array.isArray(
        safe
          .configurationBlockers
      )
        ? safe
            .configurationBlockers
        : [],
    blockers:
      blockers.map(
        blocker => ({
          productId:
            blocker
              ?.productId ||
            null,
          productExists:
            blocker
              ?.productExists ===
            true,
          missingEligibleStores:
            Number(
              blocker
                ?.missingEligibleStores ||
              0
            ),
          rejectedReasons:
            blocker
              ?.rejectedReasons &&
            typeof blocker
              .rejectedReasons ===
              "object"
              ? blocker
                  .rejectedReasons
              : {},
        })
      ),
  };
}


module.exports = {
  DEFAULT_CLOSED_BETA_MIN_READY_VARIANTS,
  DEFAULT_CLOSED_BETA_MIN_FINAL_COST_STORES,
  isKnownShipping,
  isStandardOffer,
  uniqueStores,
  readAutomationState,
  evaluateOfferForReadiness,
  buildBetaReadiness,
  buildBetaHealthSnapshot,
};
