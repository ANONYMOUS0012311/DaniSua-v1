const {
  getOfferById,
  upsertOffer,
} = require("./database");


function requireText(
  value,
  name
) {
  const text =
    String(
      value ??
      ""
    )
      .trim();

  if (!text) {
    throw new Error(
      `${name} is required`
    );
  }

  return text;
}


function requireFiniteMoney(
  value,
  name
) {
  const number =
    Number(
      value
    );

  if (
    !Number.isFinite(
      number
    ) ||
    number < 0
  ) {
    throw new Error(
      `${name} must be a non-negative number`
    );
  }

  return number;
}


function requireBoolean(
  value,
  name
) {
  if (
    value === true ||
    value === false
  ) {
    return value;
  }

  throw new Error(
    `${name} must be boolean`
  );
}


function normalizeObservedAt(
  value
) {
  const raw =
    value === "now" ||
    value === undefined ||
    value === null ||
    value === ""
      ? new Date()
          .toISOString()
      : String(
          value
        );

  const time =
    Date.parse(
      raw
    );

  if (
    !Number.isFinite(
      time
    )
  ) {
    throw new Error(
      "observedAt must be a valid ISO timestamp or 'now'"
    );
  }

  const normalized =
    new Date(
      time
    )
      .toISOString();

  const futureToleranceMs =
    5 * 60 * 1000;

  if (
    time >
    Date.now() +
      futureToleranceMs
  ) {
    throw new Error(
      "observedAt cannot be in the future"
    );
  }

  return normalized;
}


function formatItalyTime(
  iso
) {
  return new Intl
    .DateTimeFormat(
      "it-IT",
      {
        dateStyle:
          "short",
        timeStyle:
          "short",
        timeZone:
          "Europe/Rome",
      }
    )
    .format(
      new Date(
        iso
      )
    );
}


function verifyOffer(
  db,
  {
    offerId,
    verifier,
    observedAt = "now",
    price,
    shipping,
    stock,
    condition,
    seller,
    url,
    image = null,
    gtin = null,
    sourceUpdatedAt = null,
  } = {}
) {
  const id =
    requireText(
      offerId,
      "offerId"
    );

  const current =
    getOfferById(
      db,
      id
    );

  if (!current) {
    throw new Error(
      `Offer not found: ${id}`
    );
  }

  const verifiedBy =
    requireText(
      verifier,
      "verifier"
    );

  const observed =
    normalizeObservedAt(
      observedAt
    );

  const offerPrice =
    requireFiniteMoney(
      price,
      "price"
    );

  const shippingPrice =
    requireFiniteMoney(
      shipping,
      "shipping"
    );

  const stockValue =
    requireBoolean(
      stock,
      "stock"
    );

  const normalizedCondition =
    requireText(
      condition,
      "condition"
    )
      .toLowerCase();

  if (
    normalizedCondition !==
    "new"
  ) {
    throw new Error(
      "Closed beta verification accepts condition=new only"
    );
  }

  const normalizedSeller =
    requireText(
      seller,
      "seller"
    );

  const normalizedUrl =
    requireText(
      url,
      "url"
    );

  let parsedUrl = null;

  try {
    parsedUrl =
      new URL(
        normalizedUrl
      );
  } catch {
    throw new Error(
      "url must be a valid absolute URL"
    );
  }

  if (
    ![
      "http:",
      "https:",
    ].includes(
      parsedUrl.protocol
    )
  ) {
    throw new Error(
      "url must use http or https"
    );
  }

  const payload =
    current.payload &&
    typeof current
      .payload ===
      "object"
      ? current.payload
      : {};

  const ingestedAt =
    new Date()
      .toISOString();

  const next = {
    ...payload,
    id:
      current.id,
    source:
      current.source,
    store:
      current.store,
    seller:
      normalizedSeller,
    productId:
      current.productId,
    familyId:
      current.familyId,
    title:
      current.title,
    offer_price:
      offerPrice,
    currency:
      current.currency ||
      "EUR",
    old_price:
      current.old_price ??
      null,
    shipping_price:
      shippingPrice,
    stock:
      stockValue,
    condition:
      normalizedCondition,
    url:
      normalizedUrl,
    image:
      image
        ? String(
            image
          )
        : null,
    gtin:
      gtin
        ? String(
            gtin
          )
        : (
            payload.gtin ??
            null
          ),
    observedAt:
      observed,
    verifiedAt:
      observed,
    ingestedAt,
    sourceUpdatedAt:
      sourceUpdatedAt
        ? new Date(
            sourceUpdatedAt
          )
            .toISOString()
        : (
            payload
              .sourceUpdatedAt ??
            null
          ),
    pricing:
      payload.pricing &&
      typeof payload.pricing ===
        "object"
        ? payload.pricing
        : {
            type:
              "standard",
            conditional:
              false,
            conditions: [],
            paymentOptions: [],
          },
    trust:
      payload.trust ||
      (
        current.trustTier
          ? {
              trustTier:
                current
                  .trustTier,
              betaEligible:
                true,
            }
          : null
      ),
    productMatch:
      payload
        .productMatch ||
      {
        confidence:
          current
            .matchConfidence ??
          1,
        reason:
          current
            .matchReason ||
          "manual_verification",
        decision:
          "AUTO_MATCH",
      },
    verification: {
      method:
        "assisted_manual",
      verifiedBy,
      observedAt:
        observed,
      recordedAt:
        ingestedAt,
    },
  };

  const saved =
    upsertOffer(
      db,
      next
    );

  return {
    offerId:
      saved.id,
    productId:
      saved.productId,
    store:
      saved.store,
    seller:
      next.seller,
    price:
      saved.offer_price,
    shipping:
      saved.shipping_price,
    finalCost:
      Number(
        (
          saved.offer_price +
          saved.shipping_price
        )
          .toFixed(
            2
          )
      ),
    stock:
      saved.stock,
    condition:
      next.condition,
    url:
      saved.url,
    image:
      next.image,
    gtin:
      next.gtin,
    observedAt:
      observed,
    observedAtItaly:
      formatItalyTime(
        observed
      ),
    verifiedBy,
  };
}


module.exports = {
  normalizeObservedAt,
  formatItalyTime,
  verifyOffer,
};
