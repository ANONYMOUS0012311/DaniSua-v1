function normalizeText(value) {
  return String(value || "")
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}


const COLOR_GROUPS = {
  black: [
    "black",
    "nero",
    "jetblack",
    "jet black",
    "charcoal",
    "graphite",
    "grafite",
  ],
  white: [
    "white",
    "bianco",
    "blanco",
  ],
  gray: [
    "gray",
    "grey",
    "grigio",
  ],
  blue: [
    "blue",
    "blu",
    "navy",
    "cobalt",
  ],
  violet: [
    "violet",
    "viola",
    "lavender",
    "lilla",
  ],
  pink: [
    "pink",
    "rosa",
  ],
  green: [
    "green",
    "verde",
    "sage",
    "salvia",
  ],
};


function detectColorGroup(value) {
  const text =
    normalizeText(value);

  if (!text) {
    return null;
  }

  for (
    const [group, aliases] of
    Object.entries(
      COLOR_GROUPS
    )
  ) {
    if (
      aliases.some(
        alias =>
          text.includes(
            normalizeText(alias)
          )
      )
    ) {
      return group;
    }
  }

  return null;
}


function extractUrlText(url) {
  try {
    return normalizeText(
      decodeURIComponent(
        String(url || "")
      )
    );
  } catch {
    return normalizeText(
      url
    );
  }
}


function normalizeCapacityToGb(
  amount,
  unit
) {
  const numeric =
    Number(amount);

  if (
    !Number.isFinite(
      numeric
    )
  ) {
    return null;
  }

  return String(unit || "")
    .toLowerCase() ===
      "tb"
    ? numeric * 1024
    : numeric;
}


function extractCapacityValues(
  value
) {
  const text =
    normalizeText(
      value
    );

  const matches =
    [
      ...text.matchAll(
        /(\d+)\s*(gb|tb)/g
      ),
    ];

  return matches
    .map(
      match =>
        normalizeCapacityToGb(
          match[1],
          match[2]
        )
    )
    .filter(
      value =>
        Number.isFinite(
          value
        )
    );
}


function getExpectedStorageGb(
  product
) {
  const match =
    normalizeText(
      product?.storage
    )
      .match(
        /(\d+)\s*(gb|tb)/
      );

  return match
    ? normalizeCapacityToGb(
        match[1],
        match[2]
      )
    : null;
}


function normalizeModelText(
  value
) {
  let decoded =
    String(
      value ||
      ""
    );

  try {
    decoded =
      decodeURIComponent(
        decoded
      );
  } catch {
    // Manteniamo il valore grezzo.
  }

  return normalizeText(
    decoded.replace(
      /\+/g,
      " plus "
    )
  );
}


function extractExplicitModelIdentity(
  value
) {
  const text =
    normalizeModelText(
      value
    );

  const patterns = [
    {
      family:
        "iphone",
      regex:
        /iphone\s*(\d+)(?:\s*(pro\s*max|pro|plus|max|e))?/,
    },
    {
      family:
        "galaxy-s",
      regex:
        /(?:galaxy\s*)?s\s*(\d+)(?:\s*(ultra|plus|fe))?/,
    },
    {
      family:
        "pixel",
      regex:
        /pixel\s*(\d+)(?:\s*(pro\s*xl|pro|xl|a))?/,
    },
    {
      family:
        "redmi-note",
      regex:
        /redmi\s*note\s*(\d+)(?:\s*(pro\s*plus|pro|plus))?/,
    },
  ];

  for (
    const pattern of patterns
  ) {
    const match =
      text.match(
        pattern.regex
      );

    if (!match) {
      continue;
    }

    return {
      family:
        pattern.family,
      generation:
        match[1],
      tier:
        normalizeText(
          match[2] ||
          "base"
        )
          .replace(
            /\s+/g,
            "-"
          ),
    };
  }

  return null;
}


function evaluateExplicitModelConflict(
  product,
  url
) {
  const expected =
    extractExplicitModelIdentity(
      product?.model ||
      product?.title
    );

  const actual =
    extractExplicitModelIdentity(
      url
    );

  if (
    !expected ||
    !actual ||
    expected.family !==
      actual.family
  ) {
    return null;
  }

  if (
    expected.generation !==
      actual.generation
  ) {
    return {
      status:
        "mismatch",
      reason:
        "model_generation_conflict",
      expected,
      actual,
    };
  }

  if (
    expected.tier !==
      actual.tier
  ) {
    // Una route "base" può essere una pagina
    // configuratore condivisa (es. S26/S26+,
    // iPhone Pro/Pro Max). Non basta per
    // smentire una variante più specifica.
    if (
      expected.tier !==
        "base" &&
      actual.tier ===
        "base"
    ) {
      return null;
    }

    const genericProFamily =
      (
        expected.tier ===
          "pro-max" &&
        actual.tier ===
          "pro"
      ) ||
      (
        expected.tier ===
          "pro-xl" &&
        actual.tier ===
          "pro"
      ) ||
      (
        expected.tier ===
          "pro" &&
        [
          "pro-max",
          "pro-xl",
        ].includes(
          actual.tier
        )
      );

    if (
      genericProFamily
    ) {
      return null;
    }

    return {
      status:
        "mismatch",
      reason:
        "model_tier_conflict",
      expected,
      actual,
    };
  }

  return {
    status:
      "matched",
    reason:
      "explicit_model_identity",
    expected,
    actual,
  };
}


function getExpectedModelTokens(
  product
) {
  return normalizeText(
    product?.model ||
    product?.title ||
    ""
  )
    .split(" ")
    .filter(
      token =>
        token.length >= 2 &&
        ![
          "samsung",
          "galaxy",
          "apple",
          "iphone",
          "google",
          "pixel",
          "xiaomi",
          "redmi",
          "gb",
          "tb",
          "5g",
        ].includes(token)
    );
}


function evaluateVariantUrlIdentity(
  product,
  url
) {
  const urlText =
    extractUrlText(url);

  if (!urlText) {
    return {
      status:
        "unknown",
      reason:
        "missing_url_text",
    };
  }

  const explicitModel =
    evaluateExplicitModelConflict(
      product,
      url
    );

  if (
    explicitModel
      ?.status ===
      "mismatch"
  ) {
    return explicitModel;
  }


  const expectedColor =
    detectColorGroup(
      product?.color
    );

  const urlColor =
    detectColorGroup(
      urlText
    );

  if (
    expectedColor &&
    urlColor &&
    expectedColor !==
      urlColor
  ) {
    return {
      status:
        "mismatch",
      reason:
        "color_conflict",
      expectedColor,
      urlColor,
    };
  }

  const expectedTokens =
    getExpectedModelTokens(
      product
    );

  const distinctiveTokens =
    expectedTokens.filter(
      token =>
        /\d/.test(token) ||
        token.length >= 4
    );

  const modelHit =
    distinctiveTokens.length === 0 ||
    distinctiveTokens.some(
      token =>
        urlText.includes(
          token
        )
    );

  const hasExplicitProductShape =
    /product|pid|modelcode|smartphone|galaxy|iphone|pixel|redmi/
      .test(
        urlText
      );

  if (
    hasExplicitProductShape &&
    distinctiveTokens.length > 0 &&
    !modelHit
  ) {
    const obviousForeignModel =
      /galaxy m\d|iphone \d|pixel \d|redmi note \d|s\d{2}|a\d{2}|fold\d|flip\d/
        .test(
          urlText
        );

    if (
      obviousForeignModel
    ) {
      return {
        status:
          "mismatch",
        reason:
          "model_conflict",
      };
    }
  }

  const expectedStorageGb =
    getExpectedStorageGb(
      product
    );

  if (
    Number.isFinite(
      expectedStorageGb
    )
  ) {
    const capacities =
      extractCapacityValues(
        urlText
      );

    if (
      capacities.length > 0 &&
      !capacities.includes(
        expectedStorageGb
      )
    ) {
      return {
        status:
          "mismatch",
        reason:
          "storage_conflict",
        expectedStorage:
          product?.storage ||
          null,
        urlCapacitiesGb:
          capacities,
      };
    }
  }

  const specific =
    /modelcode|pid|\/product\//i
      .test(
        String(url || "")
      ) ||
    (
      expectedColor &&
      urlColor ===
        expectedColor
    ) ||
    modelHit;

  return {
    status:
      specific
        ? "matched"
        : "unknown",
    reason:
      specific
        ? "compatible_identity"
        : "generic_or_unproven",
  };
}


module.exports = {
  normalizeText,
  detectColorGroup,
  normalizeCapacityToGb,
  extractCapacityValues,
  getExpectedStorageGb,
  normalizeModelText,
  extractExplicitModelIdentity,
  evaluateExplicitModelConflict,
  evaluateVariantUrlIdentity,
};
