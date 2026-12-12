const {
  evaluateOfferReliability,
} = require("./freshness");


function isFiniteNonNegative(
  value
) {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0
  );
}


function isHttpUrl(
  value
) {
  if (
    typeof value !== "string" ||
    !value.trim()
  ) {
    return false;
  }

  try {
    const parsed =
      new URL(value);

    return (
      parsed.protocol === "http:" ||
      parsed.protocol === "https:"
    );
  } catch {
    return false;
  }
}


function evaluateOfferEligibility(
  offer,
  {
    now = Date.now(),
    freshHours,
    reviewHours,
    requireTrust = true,
    requireKnownStock = true,
    requireFreshness = true,
    requireKnownShipping = true,
    requireKnownCondition = true,
    requireVatIncluded = true,
    requireVerifiedVariant = true,
  } = {}
) {
  const safe =
    offer &&
    typeof offer === "object"
      ? offer
      : {};

  const reasons = [];

  const priceValid =
    isFiniteNonNegative(
      safe.offer_price
    );

  if (!priceValid) {
    reasons.push(
      "invalid_price"
    );
  }

  const urlValid =
    isHttpUrl(
      safe.url
    );

  if (!urlValid) {
    reasons.push(
      "invalid_url"
    );
  }

  const reliability =
    safe.reliability &&
    typeof safe.reliability ===
      "object"
      ? safe.reliability
      : evaluateOfferReliability(
          safe,
          {
            now,
            ...(freshHours !==
            undefined
              ? {
                  freshHours,
                }
              : {}),
            ...(reviewHours !==
            undefined
              ? {
                  reviewHours,
                }
              : {}),
          }
        );

  const freshEligible =
    reliability
      ?.eligibleForHourlyPolicy ===
      true;

  if (
    requireFreshness &&
    !freshEligible
  ) {
    reasons.push(
      "not_fresh"
    );
  }

  const conditional =
    safe.pricing
      ?.conditional ===
      true;

  if (conditional) {
    reasons.push(
      "conditional_price"
    );
  }

  const stockEligible =
    requireKnownStock
      ? safe.stock === true
      : safe.stock !== false;

  if (!stockEligible) {
    reasons.push(
      safe.stock === false
        ? "out_of_stock"
        : "stock_unknown"
    );
  }

  const trustEligible =
    requireTrust
      ? safe.trust
          ?.betaEligible ===
        true
      : safe.trust
          ?.betaEligible !==
        false;

  if (!trustEligible) {
    reasons.push(
      "unverified_seller_or_store"
    );
  }

  const condition =
    typeof safe.condition ===
      "string"
      ? safe.condition
          .trim()
          .toLowerCase()
      : null;

  const conditionKnown =
    condition !== null &&
    condition !== "";

  const conditionEligible =
    requireKnownCondition
      ? condition === "new"
      : (
          !conditionKnown ||
          condition === "new"
        );

  if (!conditionEligible) {
    reasons.push(
      conditionKnown
        ? "condition_not_new"
        : "condition_unknown"
    );
  }

  const vatEligible =
    !requireVatIncluded ||
    safe.vatIncluded ===
      true;

  if (!vatEligible) {
    reasons.push(
      safe.vatIncluded ===
        false
        ? "vat_not_included"
        : "vat_unknown"
    );
  }


  const variantEligible =
    !requireVerifiedVariant ||
    safe.variantVerified ===
      true;

  if (!variantEligible) {
    reasons.push(
      "variant_not_verified"
    );
  }


  const shippingKnown =
    isFiniteNonNegative(
      safe.shipping_price
    );

  if (!shippingKnown) {
    reasons.push(
      "shipping_unknown"
    );
  }

  const anomalyNeedsReview =
    safe.needsReview ===
      true ||
    safe.anomaly
      ?.status ===
      "needs_review" ||
    safe.anomaly
      ?.needsReview ===
      true;

  if (
    anomalyNeedsReview
  ) {
    reasons.push(
      "needs_review"
    );
  }

  const displayEligible =
    priceValid;

  const clickEligible =
    displayEligible &&
    urlValid;

  const baseCommercialEligible =
    displayEligible &&
    (
      !requireFreshness ||
      freshEligible
    ) &&
    !conditional &&
    stockEligible &&
    trustEligible &&
    conditionEligible &&
    vatEligible &&
    variantEligible &&
    !anomalyNeedsReview;

  const compareEligible =
    baseCommercialEligible &&
    (
      !requireKnownShipping ||
      shippingKnown
    );

  const recommendationEligible =
    compareEligible;

  const bestOfferEligible =
    recommendationEligible;

  return {
    displayEligible,
    clickEligible,
    compareEligible,
    recommendationEligible,
    bestOfferEligible,
    reasons:
      [...new Set(
        reasons
      )],
    reliability,
    shippingKnown,
    trustEligible,
    stockEligible,
    conditionEligible,
    vatEligible,
    variantEligible,
    anomalyNeedsReview,
  };
}


function attachOfferEligibility(
  offer,
  options = {}
) {
  if (
    !offer ||
    typeof offer !==
      "object"
  ) {
    return null;
  }

  return {
    ...offer,
    eligibility:
      evaluateOfferEligibility(
        offer,
        options
      ),
  };
}


module.exports = {
  isFiniteNonNegative,
  isHttpUrl,
  evaluateOfferEligibility,
  attachOfferEligibility,
};
