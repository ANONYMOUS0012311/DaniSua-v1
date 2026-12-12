const BETA_PILOT_PRODUCT_IDS = [
  "apple-iphone-17-256-black",
  "google-pixel-11-256-obsidian",
  "samsung-galaxy-s26-256-black",
];


function envFlag(
  value,
  fallback = false
) {
  if (
    value === undefined ||
    value === null ||
    String(value).trim() === ""
  ) {
    return fallback;
  }

  return [
    "1",
    "true",
    "yes",
    "on",
  ].includes(
    String(value)
      .trim()
      .toLowerCase()
  );
}


function isClosedBetaSurfaceEnabled(
  env = process.env
) {
  return envFlag(
    env
      ?.DANISUA_CLOSED_BETA_MODE,
    false
  );
}


function isBetaKillSwitchEnabled(
  env = process.env
) {
  return envFlag(
    env
      ?.DANISUA_BETA_KILL_SWITCH,
    false
  );
}


function filterPilotOffers(
  offers,
  env = process.env
) {
  const source =
    Array.isArray(offers)
      ? offers
      : [];

  if (
    !isClosedBetaSurfaceEnabled(
      env
    )
  ) {
    return source;
  }

  const allowed =
    new Set(
      BETA_PILOT_PRODUCT_IDS
    );

  return source.filter(
    offer =>
      allowed.has(
        offer?.productId
      )
  );
}


module.exports = {
  BETA_PILOT_PRODUCT_IDS,
  envFlag,
  isClosedBetaSurfaceEnabled,
  isBetaKillSwitchEnabled,
  filterPilotOffers,
};
