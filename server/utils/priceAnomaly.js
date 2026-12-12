function isFiniteNonNegative(
  value
) {
  return (
    typeof value === "number" &&
    Number.isFinite(value) &&
    value >= 0
  );
}


function getConfirmedFinalCost(
  offer
) {
  if (
    !offer ||
    !isFiniteNonNegative(
      offer.offer_price
    ) ||
    !isFiniteNonNegative(
      offer.shipping_price
    )
  ) {
    return null;
  }

  return (
    offer.offer_price +
    offer.shipping_price
  );
}


function median(
  values
) {
  const clean =
    values
      .filter(
        Number.isFinite
      )
      .sort(
        (a, b) => a - b
      );

  if (
    clean.length === 0
  ) {
    return null;
  }

  const middle =
    Math.floor(
      clean.length / 2
    );

  return (
    clean.length % 2 === 0
      ? (
          clean[middle - 1] +
          clean[middle]
        ) / 2
      : clean[middle]
  );
}


function applyPriceAnomalyPolicy(
  offers,
  {
    lowRatio = 0.6,
    highRatio = 1.6,
    minimumComparableOffers = 3,
  } = {}
) {
  const source =
    Array.isArray(offers)
      ? offers
      : [];

  const groups =
    new Map();

  for (
    const offer of source
  ) {
    const finalCost =
      getConfirmedFinalCost(
        offer
      );

    const comparable =
      finalCost !== null &&
      offer.stock !== false &&
      offer.pricing
        ?.conditional !==
        true;

    if (
      !comparable ||
      !offer.productId
    ) {
      continue;
    }

    if (
      !groups.has(
        offer.productId
      )
    ) {
      groups.set(
        offer.productId,
        []
      );
    }

    groups
      .get(
        offer.productId
      )
      .push(
        finalCost
      );
  }

  const medians =
    new Map();

  for (
    const [
      productId,
      values,
    ] of groups
  ) {
    if (
      values.length >=
      minimumComparableOffers
    ) {
      medians.set(
        productId,
        median(values)
      );
    }
  }

  return source.map(
    offer => {
      const baseline =
        medians.get(
          offer.productId
        );

      const finalCost =
        getConfirmedFinalCost(
          offer
        );

      if (
        !Number.isFinite(
          baseline
        ) ||
        baseline <= 0 ||
        finalCost === null
      ) {
        return offer;
      }

      const ratio =
        finalCost /
        baseline;

      if (
        ratio >= lowRatio &&
        ratio <= highRatio
      ) {
        return offer;
      }

      return {
        ...offer,
        needsReview:
          true,
        anomaly: {
          status:
            "needs_review",
          reason:
            "price_outlier",
          medianFinalCost:
            baseline,
          finalCost,
          ratio,
          thresholds: {
            lowRatio,
            highRatio,
          },
        },
      };
    }
  );
}


module.exports = {
  isFiniteNonNegative,
  getConfirmedFinalCost,
  median,
  applyPriceAnomalyPolicy,
};
