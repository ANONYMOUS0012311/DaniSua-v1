const fs = require("fs");
const path = require("path");
const {
  spawn,
} = require("child_process");


const PROJECT_ROOT =
  path.join(
    __dirname,
    "..",
    ".."
  );

const DATA_DIR =
  path.join(
    PROJECT_ROOT,
    "data"
  );

const SERVER_PATH =
  path.join(
    __dirname,
    "..",
    "index.js"
  );

const FIXTURE_NAME =
  `.offers.beta-surface-${process.pid}.json`;

const FIXTURE_PATH =
  path.join(
    DATA_DIR,
    FIXTURE_NAME
  );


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


function sleep(ms) {
  return new Promise(
    resolve =>
      setTimeout(
        resolve,
        ms
      )
  );
}


function buildOffer({
  id,
  productId,
  store,
  observedAt,
}) {
  return {
    id,
    productId,
    store,
    seller:
      store,
    offer_price:
      900,
    currency:
      "EUR",
    shipping_price:
      0,
    stock:
      true,
    condition:
      "new",
    url:
      `https://example.com/${id}`,
    observedAt,
    pricing: {
      type:
        "standard",
      conditional:
        false,
      conditions: [],
      paymentOptions: [],
    },
  };
}


async function waitReady(
  child,
  baseUrl
) {
  for (
    let attempt = 0;
    attempt < 80;
    attempt += 1
  ) {
    if (
      child.exitCode !==
      null
    ) {
      throw new Error(
        `Server exited early: ${child.exitCode}`
      );
    }

    try {
      const response =
        await fetch(
          `${baseUrl}/health`
        );

      if (response.ok) {
        return;
      }
    } catch {
      // still starting
    }

    await sleep(100);
  }

  throw new Error(
    "Beta surface server did not become ready"
  );
}


async function stopChild(
  child
) {
  child.kill(
    "SIGTERM"
  );

  for (
    let attempt = 0;
    attempt < 20;
    attempt += 1
  ) {
    if (
      child.exitCode !==
      null
    ) {
      return;
    }

    await sleep(50);
  }

  if (
    child.exitCode ===
      null
  ) {
    child.kill(
      "SIGKILL"
    );
  }
}


async function runServer({
  port,
  killSwitch,
}) {
  const allowlist = [
    "apple-iphone-17-256-black",
    "google-pixel-11-256-obsidian",
    "apple-iphone-16-128-black",
  ];

  const child =
    spawn(
      process.execPath,
      [
        SERVER_PATH,
      ],
      {
        cwd:
          PROJECT_ROOT,
        env: {
          ...process.env,
          NODE_ENV:
            "production",
          PORT:
            String(port),
          HOST:
            "127.0.0.1",
          DANISUA_SOURCE_MODE:
            "local",
          DANISUA_OFFERS_FILE:
            FIXTURE_NAME,
          BETA_MODE:
            "true",
          BETA_ALLOWLIST:
            allowlist.join(","),
          BETA_KILL_SWITCH:
            killSwitch
              ? "true"
              : "false",
          AWIN_SYNC_ENABLED:
            "false",
        },
        stdio: [
          "ignore",
          "ignore",
          "pipe",
        ],
      }
    );

  const baseUrl =
    `http://127.0.0.1:${port}`;

  await waitReady(
    child,
    baseUrl
  );

  return {
    child,
    baseUrl,
  };
}


async function main() {
  const observedAt =
    new Date(
      Date.now() -
      10 * 60 * 1000
    )
      .toISOString();

  const offers = [
    buildOffer({
      id:
        "allowed-iphone17",
      productId:
        "apple-iphone-17-256-black",
      store:
        "Apple",
      observedAt,
    }),
    buildOffer({
      id:
        "stale-iphone17",
      productId:
        "apple-iphone-17-256-black",
      store:
        "Old Store",
      observedAt:
        "2026-01-01T00:00:00Z",
    }),
    buildOffer({
      id:
        "excluded-iphone17-512",
      productId:
        "apple-iphone-17-512-white",
      store:
        "MediaWorld",
      observedAt,
    }),
    buildOffer({
      id:
        "allowed-pixel",
      productId:
        "google-pixel-11-256-obsidian",
      store:
        "MediaWorld",
      observedAt,
    }),
    buildOffer({
      id:
        "allowed-iphone16",
      productId:
        "apple-iphone-16-128-black",
      store:
        "Unieuro",
      observedAt,
    }),
  ];

  fs.writeFileSync(
    FIXTURE_PATH,
    JSON.stringify(
      offers,
      null,
      2
    )
  );

  let openServer =
    null;

  let killedServer =
    null;

  try {
    openServer =
      await runServer({
        port:
          3202,
        killSwitch:
          false,
      });

    const searchResponse =
      await fetch(
        `${openServer.baseUrl}/search?q=${encodeURIComponent(
          "iPhone 17"
        )}`
      );

    assert(
      searchResponse.ok,
      "Search beta surface deve rispondere 200"
    );

    const search =
      await searchResponse
        .json();

    assert(
      Array.isArray(
        search.results
      ) &&
      search.results.length ===
        1 &&
      search.results[0]
        .productId ===
        "apple-iphone-17-256-black",
      "BETA_ALLOWLIST deve nascondere varianti fuori pilota e offerte stale dalla superficie beta"
    );

    const healthResponse =
      await fetch(
        `${openServer.baseUrl}/health`
      );

    const health =
      await healthResponse
        .json();

    assert(
      health
        .beta
        ?.beta
        ?.modeEnabled ===
        true &&
      health
        .beta
        ?.beta
        ?.allowlistCount ===
        3,
      "Health deve mostrare BETA_MODE e allowlist coerenti"
    );

    await stopChild(
      openServer.child
    );

    openServer = null;

    killedServer =
      await runServer({
        port:
          3203,
        killSwitch:
          true,
      });

    const killedResponse =
      await fetch(
        `${killedServer.baseUrl}/search?q=iphone`
      );

    const killedBody =
      await killedResponse
        .json();

    assert(
      killedResponse.status ===
        503 &&
      killedBody.status ===
        "beta_paused" &&
      killedBody.canRecommend ===
        false,
      "Kill switch deve bloccare la ricerca con beta_paused"
    );

    const killedHealthResponse =
      await fetch(
        `${killedServer.baseUrl}/health`
      );

    const killedHealth =
      await killedHealthResponse
        .json();

    assert(
      killedHealth
        .runtime
        ?.offerSnapshotCount >
        0 &&
      killedHealth
        .beta
        ?.beta
        ?.killSwitchEnabled ===
        true &&
      killedHealth
        .beta
        ?.readyForClosedBeta ===
        false,
      "Kill switch deve chiudere la superficie senza nascondere i dati a health/readiness"
    );

    console.log(
      "✅ BETA SURFACE — exact allowlist + kill switch"
    );
  } finally {
    if (openServer) {
      await stopChild(
        openServer.child
      );
    }

    if (killedServer) {
      await stopChild(
        killedServer.child
      );
    }

    fs.rmSync(
      FIXTURE_PATH,
      {
        force: true,
      }
    );
  }
}


main()
  .catch(
    error => {
      console.error(
        "❌ BETA SURFACE",
        error.message
      );

      fs.rmSync(
        FIXTURE_PATH,
        {
          force: true,
        }
      );

      process.exitCode = 1;
    }
  );
