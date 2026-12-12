const {
  BETA_PILOT_PRODUCT_IDS,
  isClosedBetaSurfaceEnabled,
  isBetaKillSwitchEnabled,
  filterPilotOffers,
} = require("../utils/betaSurface");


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
  const enabledEnv = {
    DANISUA_CLOSED_BETA_MODE:
      "true",
    DANISUA_BETA_KILL_SWITCH:
      "false",
  };

  assert(
    BETA_PILOT_PRODUCT_IDS
      .length === 3,
    "La beta chiusa deve esporre esattamente 3 varianti pilota"
  );

  assert(
    isClosedBetaSurfaceEnabled(
      enabledEnv
    ) === true,
    "Closed beta mode deve attivarsi esplicitamente"
  );

  assert(
    isBetaKillSwitchEnabled(
      enabledEnv
    ) === false,
    "Kill switch deve essere spento per default operativo"
  );

  assert(
    isBetaKillSwitchEnabled({
      DANISUA_BETA_KILL_SWITCH:
        "true",
    }) === true,
    "Kill switch deve poter bloccare la beta"
  );

  const offers = [
    {
      id: "iphone17",
      productId:
        "apple-iphone-17-256-black",
    },
    {
      id: "pixel11",
      productId:
        "google-pixel-11-256-obsidian",
    },
    {
      id: "iphone16",
      productId:
        "samsung-galaxy-s26-256-black",
    },
    {
      id: "outside",
      productId:
        "samsung-galaxy-s26-256-white",
    },
  ];

  const filtered =
    filterPilotOffers(
      offers,
      enabledEnv
    );

  assert(
    filtered.length === 3 &&
    filtered.every(
      offer =>
        offer.id !==
        "outside"
    ),
    "Il beta allowlist deve nascondere prodotti fuori dai 3 piloti"
  );

  const disabled =
    filterPilotOffers(
      offers,
      {}
    );

  assert(
    disabled.length ===
      offers.length,
    "Fuori dalla closed beta il filtro non deve alterare il catalogo"
  );

  console.log(
    "✅ BETA SURFACE — allowlist e kill switch"
  );
}


try {
  main();
} catch (error) {
  console.error(
    "❌ BETA SURFACE",
    error.message
  );

  process.exitCode = 1;
}
