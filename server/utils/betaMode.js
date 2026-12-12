function readBoolean(value) {
  return String(value || "")
    .trim()
    .toLowerCase() === "true";
}


function parseBetaAllowlist(value) {
  return [
    ...new Set(
      String(value || "")
        .split(",")
        .map(item => item.trim())
        .filter(Boolean)
    ),
  ];
}


function getBetaConfig(env = process.env) {
  const modeEnabled =
    readBoolean(
      env.BETA_MODE
    );

  const killSwitchEnabled =
    readBoolean(
      env.BETA_KILL_SWITCH
    );

  const allowlist =
    parseBetaAllowlist(
      env.BETA_ALLOWLIST
    );

  return {
    modeEnabled,
    killSwitchEnabled,
    allowlist,
    allowlistConfigured:
      allowlist.length > 0,
    expectedPilotVariants: 3,
    surfaceOpen:
      modeEnabled &&
      !killSwitchEnabled &&
      allowlist.length > 0,
  };
}


function filterOffersForBeta(
  offers,
  env = process.env
) {
  const source =
    Array.isArray(offers)
      ? offers
      : [];

  const config =
    getBetaConfig(env);

  if (!config.modeEnabled) {
    return source;
  }

  if (
    config.killSwitchEnabled ||
    !config.allowlistConfigured
  ) {
    return [];
  }

  const allowed =
    new Set(
      config.allowlist
    );

  return source.filter(
    offer =>
      allowed.has(
        String(
          offer?.productId ||
          ""
        )
      )
  );
}


module.exports = {
  readBoolean,
  parseBetaAllowlist,
  getBetaConfig,
  filterOffersForBeta,
};
