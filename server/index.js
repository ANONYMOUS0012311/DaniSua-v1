const express = require("express");
const cors = require("cors");
const crypto = require("crypto");
const smartphoneCatalogTargets = require("../data/catalog_targets.smartphones.json");
const smartphoneVariantMarketState = require("../data/variant_market_status.smartphones.json");
const productsCatalog = require("../data/products.json");

const sourceRegistry = require("./sources/registry");

const {
  buildBetaReadiness,
  buildBetaHealthSnapshot,
} = require("./utils/betaReadiness");

const {
  getBetaConfig,
} = require("./utils/betaMode");

const {
  fetchProductImageUrl,
} = require("./utils/productImage");

const {
  logInfo,
  logError,
} = require("./utils/logger");

const {
  startAwinRuntimeScheduler,
} = require("./integrations/awinScheduler");

const {
  prepareRuntimeStorage,
  getRuntimeStorageStatus,
} = require("./db/runtimeStorage");

const {
  getUniqueFamilies,
  getLowestOffer,
  isDefaultComparableOffer,
  getKnownFinalCost,
  getOfferDecisionCost,
  getOfferSelection,
  getFamilyScore,
  rankByCriterion,
  rankByObjectives,
  rankQualityAndPrice,
  rankObjectivesAndPrice,
} = require("./utils/rankProducts");

const {
  analyzeRecommendationNeed,
  detectUseCase,
} = require("./utils/recommendationEngine");

const {
  finalizeOfferOutcome,
} = require("./utils/offerOutcome");

const app = express();

let awinRuntimeScheduler =
  null;


function getAwinHealthStatus() {
  const state =
    awinRuntimeScheduler
      ?.getState
      ?.();

  const config =
    state
      ?.config ||
    null;

  return {
    enabled:
      Boolean(
        config
          ?.enabled
      ),

    ready:
      Boolean(
        config
          ?.ready
      ),

    reason:
      config
        ?.reason ||
      (
        awinRuntimeScheduler
          ? null
          : "not_started"
      ),

    intervalMinutes:
      config
        ?.intervalMinutes ??
      null,

    advertiserCount:
      config
        ?.advertiserCount ??
      0,

    running:
      Boolean(
        state
          ?.running
      ),

    scheduled:
      Boolean(
        state
          ?.scheduled
      ),

    lastRunAt:
      state
        ?.lastRunAt ||
      null,

    lastResult:
      state
        ?.lastResult ||
      null,
  };
}


// ========================================
// RUNTIME CONFIG
// ========================================

const PORT =
  Number(
    process.env.PORT
  ) ||
  3000;


const HOST =
  process.env.HOST ||
  "0.0.0.0";


const REQUEST_ID_PATTERN =
  /^[A-Za-z0-9._:-]{1,80}$/;


function getRequestId(req) {
  const incoming =
    req.get(
      "x-request-id"
    );

  if (
    incoming &&
    REQUEST_ID_PATTERN.test(
      incoming
    )
  ) {
    return incoming;
  }

  return crypto
    .randomUUID();
}


app.use(
  (
    req,
    res,
    next
  ) => {
    const requestId =
      getRequestId(
        req
      );

    const startedAt =
      process
        .hrtime
        .bigint();

    req.requestId =
      requestId;

    res.setHeader(
      "X-Request-Id",
      requestId
    );

    res.on(
      "finish",
      () => {
        const durationNs =
          process
            .hrtime
            .bigint() -
          startedAt;

        const durationMs =
          Number(
            durationNs /
            1000000n
          );

        logInfo(
          "http_request",
          {
            requestId,
            method:
              req.method,
            path:
              req.path,
            status:
              res.statusCode,
            durationMs,
          }
        );
      }
    );

    next();
  }
);


// ========================================
// CORS
// ========================================

const DEFAULT_ALLOWED_ORIGINS = [
  "https://danisua.netlify.app",
];


const ENV_ALLOWED_ORIGINS =
  String(
    process.env.CORS_ORIGINS ||
    ""
  )
    .split(",")
    .map(
      origin =>
        origin.trim()
    )
    .filter(Boolean);


const ALLOWED_ORIGINS =
  new Set([
    ...DEFAULT_ALLOWED_ORIGINS,
    ...ENV_ALLOWED_ORIGINS,
  ]);


function isLocalDevelopmentOrigin(
  origin
) {
  if (!origin) {
    return false;
  }


  try {
    const url =
      new URL(origin);


    return (
      url.hostname ===
        "localhost" ||
      url.hostname ===
        "127.0.0.1"
    );

  } catch {
    return false;
  }
}


function isDaniSuaNetlifyPreviewOrigin(
  origin
) {
  if (!origin) {
    return false;
  }

  try {
    const url =
      new URL(origin);

    return (
      url.protocol === "https:" &&
      /^[a-z0-9-]+--danisua\.netlify\.app$/
        .test(
          url.hostname
        )
    );
  } catch {
    return false;
  }
}


function isAllowedOrigin(
  origin
) {
  if (!origin) {
    return true;
  }


  if (
    ALLOWED_ORIGINS.has(
      origin
    )
  ) {
    return true;
  }


  if (
    isDaniSuaNetlifyPreviewOrigin(
      origin
    )
  ) {
    return true;
  }


  if (
    process.env.NODE_ENV !==
      "production" &&
    isLocalDevelopmentOrigin(
      origin
    )
  ) {
    return true;
  }


  return false;
}


app.use(
  cors({
    origin:
      (
        origin,
        callback
      ) => {
        if (
          isAllowedOrigin(
            origin
          )
        ) {
          return callback(
            null,
            true
          );
        }


        const error =
          new Error(
            "Origin not allowed by DaniSua CORS policy"
          );

        error.status =
          403;

        error.code =
          "cors_origin_denied";

        return callback(
          error
        );
      },

    methods: [
      "GET",
      "POST",
      "OPTIONS",
    ],

    allowedHeaders: [
      "Content-Type",
      "Authorization",
    ],
  })
);


app.use(
  express.json({
    limit:
      "1mb",
  })
);


// ========================================
// BETA METRICS — PRIVACY SAFE
//
// Non logghiamo la query dell'utente.
// Solo esiti aggregabili e click offerta.
// ========================================

function safeMetricText(
  value,
  maxLength = 120
) {
  if (
    value === null ||
    value === undefined
  ) {
    return null;
  }

  const text =
    String(value)
      .replace(
        /[\u0000-\u001F\u007F]/g,
        " "
      )
      .replace(
        /\s+/g,
        " "
      )
      .trim();

  if (!text) {
    return null;
  }

  return text.slice(
    0,
    maxLength
  );
}


app.use(
  (
    req,
    res,
    next
  ) => {
    if (
      req.method !== "GET" ||
      req.path !== "/search"
    ) {
      return next();
    }

    const originalJson =
      res.json.bind(
        res
      );

    res.json =
      payload => {
        const responsePayload =
          payload &&
          typeof payload ===
            "object" &&
          !Array.isArray(
            payload
          )
            ? {
                ...payload,
                requestId:
                  payload.requestId ||
                  req.requestId ||
                  null,
              }
            : payload;

        if (
          responsePayload &&
          typeof responsePayload ===
            "object"
        ) {
          logInfo(
            "search_outcome",
            {
              requestId:
                req.requestId ||
                null,
              intent:
                safeMetricText(
                  responsePayload.intent,
                  40
                ),
              status:
                safeMetricText(
                  responsePayload.status ||
                  (
                    responsePayload.error
                      ? "error"
                      : null
                  ),
                  60
                ),
              canRecommend:
                responsePayload
                  .canRecommend ===
                true,
              count:
                Number.isFinite(
                  Number(
                    responsePayload.count
                  )
                )
                  ? Number(
                      responsePayload.count
                    )
                  : 0,
              hasBestOffer:
                Boolean(
                  responsePayload
                    .bestOffer
                ),
              clarificationNeeded:
                responsePayload
                  .clarification
                  ?.needed ===
                true,
            }
          );
        }

        return originalJson(
          responsePayload
        );
      };

    return next();
  }
);


// ========================================
// NORMALIZZAZIONE
// ========================================

const QUERY_CANONICAL_TERMS = [
  "apple",
  "iphone",
  "samsung",
  "galaxy",
  "google",
  "pixel",
  "xiaomi",
  "redmi",
  "honor",
  "oppo",
  "airpods",
  "sony",
  "nintendo",
  "switch",
  "playstation",
  "macbook",
  "batteria",
  "fotocamera",
  "economico",
  "economica",
  "migliore",
  "miglior",
  "android",
  "smartphone",
  "ricondizionato",
  "ricondizionata",
];


const QUERY_CANONICAL_TERM_SET =
  new Set(
    QUERY_CANONICAL_TERMS
  );


function editDistance(
  left,
  right
) {
  const a =
    String(
      left || ""
    );

  const b =
    String(
      right || ""
    );

  const matrix =
    Array.from(
      {
        length:
          a.length + 1,
      },
      () =>
        Array(
          b.length + 1
        )
          .fill(0)
    );

  for (
    let i = 0;
    i <= a.length;
    i += 1
  ) {
    matrix[i][0] =
      i;
  }

  for (
    let j = 0;
    j <= b.length;
    j += 1
  ) {
    matrix[0][j] =
      j;
  }

  for (
    let i = 1;
    i <= a.length;
    i += 1
  ) {
    for (
      let j = 1;
      j <= b.length;
      j += 1
    ) {
      const substitutionCost =
        a[i - 1] ===
        b[j - 1]
          ? 0
          : 1;

      matrix[i][j] =
        Math.min(
          matrix[i - 1][j] +
            1,
          matrix[i][j - 1] +
            1,
          matrix[i - 1][j - 1] +
            substitutionCost
        );

      if (
        i > 1 &&
        j > 1 &&
        a[i - 1] ===
          b[j - 2] &&
        a[i - 2] ===
          b[j - 1]
      ) {
        matrix[i][j] =
          Math.min(
            matrix[i][j],
            matrix[i - 2][j - 2] +
              1
          );
      }
    }
  }

  return matrix[
    a.length
  ][
    b.length
  ];
}


function normalizeKnownQueryTypos(
  value
) {
  return String(
    value || ""
  )
    .split(" ")
    .map(
      token => {
        if (
          token.length < 5 ||
          QUERY_CANONICAL_TERM_SET
            .has(
              token
            )
        ) {
          return token;
        }

        let bestTerm =
          null;
        let bestDistance =
          Infinity;
        let tied =
          false;

        for (
          const term of
          QUERY_CANONICAL_TERMS
        ) {
          const threshold =
            term.length >= 7
              ? 2
              : 1;

          if (
            Math.abs(
              token.length -
                term.length
            ) >
            threshold
          ) {
            continue;
          }

          const distance =
            editDistance(
              token,
              term
            );

          if (
            distance <
            bestDistance
          ) {
            bestDistance =
              distance;
            bestTerm =
              term;
            tied =
              false;
          } else if (
            distance ===
              bestDistance
          ) {
            tied =
              true;
          }
        }

        if (
          !bestTerm ||
          tied
        ) {
          return token;
        }

        const threshold =
          bestTerm.length >= 7
            ? 2
            : 1;

        return bestDistance <=
          threshold
          ? bestTerm
          : token;
      }
    )
    .join(" ");
}


function normalizeText(value) {
  const normalized =
    String(value || "")
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/€/g, " euro ")
      .replace(/\+/g, " plus ")
      .replace(/[^a-z0-9]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();

  return normalizeKnownQueryTypos(
    normalized
  );
}


// ========================================
// VALORI UNICI
// ========================================

function uniqueValues(products, field) {
  return [
    ...new Set(
      products
        .map(product => product[field])
        .filter(Boolean)
        .map(String)
    ),
  ];
}


// ========================================
// QUERY CONTIENE VALORE?
// ========================================

function queryContains(query, value) {
  if (!query || !value) {
    return false;
  }

  return normalizeText(query).includes(
    normalizeText(value)
  );
}


function matchSpecificModels(
  query,
  models
) {
  const normalizedQuery =
    normalizeText(query);

  const exact =
    models.filter(
      model =>
        normalizedQuery ===
        normalizeText(model)
    );

  if (exact.length > 0) {
    return exact;
  }

  const partial =
    models.filter(
      model =>
        queryContains(
          query,
          model
        )
    );

  if (partial.length <= 1) {
    return partial;
  }

  const longest =
    Math.max(
      ...partial.map(
        model =>
          normalizeText(model).length
      )
    );

  return partial.filter(
    model =>
      normalizeText(model).length ===
      longest
  );
}


// ========================================
// OBIETTIVO PREZZO
// ========================================

function hasPriceObjective(query) {
  const q = normalizeText(query);

  const signals = [
    "piu economico",
    "piu economica",
    "meno caro",
    "meno cara",
    "prezzo piu basso",
    "miglior prezzo",
    "migliore prezzo",
    "migliore offerta",
    "offerta migliore",
    "piu conveniente",
    "offerta piu conveniente",
    "cheapest",
    "lowest price",
    "mas barato",
    "mejor oferta",
  ];

  return signals.some(
    signal => q.includes(signal)
  );
}


// ========================================
// CATEGORIA
// ========================================

function detectCategory(query) {
  const q = normalizeText(query);

  const categories = [
    {
      value: "smartphone",
      aliases: [
        "smartphone",
        "telefono",
        "telefoni",
        "cellulare",
        "cellulari",
        "iphone",
        "galaxy",
        "samsung",
        "pixel",
        "google pixel",
        "xiaomi",
        "redmi",
        "honor",
        "oppo",
        "android",
      ],
    },

    {
      value: "auriculares",
      aliases: [
        "cuffie",
        "auricolari",
        "headphone",
        "headphones",
        "airpods",
        "xm5",
        "xm6",
        "wh 1000xm",
      ],
    },

    {
      value: "portatil",
      aliases: [
        "portatile",
        "portatili",
        "laptop",
        "notebook",
        "macbook",
      ],
    },

    {
      value: "tablet",
      aliases: [
        "tablet",
        "tablets",
        "ipad",
      ],
    },

    {
      value: "consola",
      aliases: [
        "console",
        "playstation",
        "ps5",
        "xbox",
        "nintendo",
        "switch",
      ],
    },
  ];

  for (const category of categories) {
    if (
      category.aliases.some(
        alias => q.includes(alias)
      )
    ) {
      return category.value;
    }
  }

  return null;
}


// ========================================
// RICHIESTA GENERICA DI CATEGORIA
// ========================================

const CATEGORY_GENERIC_ALIASES = {
  smartphone: [
    "smartphone",
    "telefono",
    "telefoni",
    "cellulare",
    "cellulari",
  ],
  auriculares: [
    "cuffie",
    "auricolari",
    "headphone",
    "headphones",
  ],
  portatil: [
    "portatile",
    "portatili",
    "laptop",
    "notebook",
  ],
  tablet: [
    "tablet",
    "tablets",
  ],
  consola: [
    "console",
    "consola",
  ],
};


function isGenericCategoryProductQuery(
  productQuery,
  category
) {
  if (!category) {
    return false;
  }

  const q =
    normalizeText(
      productQuery
    );

  if (!q) {
    return true;
  }

  const aliases =
    CATEGORY_GENERIC_ALIASES[
      category
    ] || [];

  return aliases.some(
    alias =>
      q ===
      normalizeText(alias)
  );
}


// ========================================
// SEGNALI NORMALIZZATI
// ========================================

function containsNormalizedSignal(
  normalizedQuery,
  signal
) {
  const query =
    normalizeText(
      normalizedQuery
    );

  const normalizedSignal =
    normalizeText(
      signal
    );

  if (
    !query ||
    !normalizedSignal
  ) {
    return false;
  }

  return (
    ` ${query} `
      .includes(
        ` ${normalizedSignal} `
      )
  );
}


// ========================================
// OBIETTIVI QUALITÀ
// ========================================

function detectQualityObjectives(query) {
  const q = normalizeText(query);

  const rules = [
    {
      criterion: "camera",
      signals: [
        "fotocamera",
        "fotocamere",
        "telecamera",
        "telecamere",
        "camera",
        "foto",
        "fotografia",
        "fotografie",
      ],
    },

    {
      criterion: "battery",
      signals: [
        "batteria",
        "autonomia",
      ],
    },

    {
      criterion: "performance",
      signals: [
        "prestazioni",
        "performance",
        "potente",
        "potenza",
        "veloce",
        "velocita",
        "gaming",
        "giocare",
        "videogiochi",
        "giochi",
      ],
    },

    {
      criterion: "display",
      signals: [
        "display",
        "schermo",
      ],
    },

    {
      criterion: "software",
      signals: [
        "software",
        "aggiornamenti",
      ],
    },

    {
      criterion: "sound",
      signals: [
        "audio",
        "suono",
        "qualita audio",
      ],
    },

    {
      criterion: "anc",
      signals: [
        "anc",
        "cancellazione rumore",
        "cancellazione del rumore",
      ],
    },

    {
      criterion: "comfort",
      signals: [
        "comfort",
        "comode",
        "comodi",
        "comodita",
      ],
    },

    {
      criterion: "portability",
      signals: [
        "leggero",
        "leggera",
        "portabilita",
        "peso",
      ],
    },

    {
      criterion: "value",
      signals: [
        "qualita prezzo",
        "rapporto qualita prezzo",
        "economico",
        "economica",
        "conveniente",
      ],
    },
  ];

  const objectives = [];

  for (const rule of rules) {
    const found =
      rule.signals.some(
        signal =>
          containsNormalizedSignal(
            q,
            signal
          )
      );

    if (found) {
      objectives.push({
        criterion: rule.criterion,
        weight: 1,
      });
    }
  }

  return objectives;
}


// ========================================
// REQUISITI HARD
// ========================================

function detectHardRequirements(query) {
  const q =
    normalizeText(query);

  const requirements = {};

  const ancSignals = [
    "anc",
    "cancellazione rumore",
    "cancellazione del rumore",
    "cancellazione attiva del rumore",
  ];

  if (
    ancSignals.some(
      signal =>
        containsNormalizedSignal(
          q,
          signal
        )
    )
  ) {
    requirements.anc = true;
  }

  if (
    containsNormalizedSignal(
      q,
      "android"
    ) ||
    q.includes(
      "non voglio iphone"
    ) ||
    q.includes(
      "senza iphone"
    )
  ) {
    requirements.platform =
      "android";
  }

  return requirements;
}


function filterOffersByHardRequirements(
  offers,
  hardRequirements
) {
  if (!Array.isArray(offers)) {
    return [];
  }

  return offers.filter(
    offer => {
      if (
        hardRequirements?.anc === true &&
        offer?.attributes?.anc !== true
      ) {
        return false;
      }

      if (
        hardRequirements?.platform ===
          "android" &&
        normalizeText(
          offer?.brand
        ) === "apple"
      ) {
        return false;
      }

      return true;
    }
  );
}


// ========================================
// INTENZIONE
// ========================================

function detectIntent(query) {
  const q = normalizeText(query);

  if (!q) {
    return "PRODUCT_SEARCH";
  }

  const priceObjective =
    hasPriceObjective(query);

  const budget =
    extractBudget(query);

  const qualityObjectives =
    detectQualityObjectives(query);

  const category =
    detectCategory(query);

  const useCase =
    detectUseCase(
      query,
      category
    );

  const productQuery =
    cleanProductQuery(
      query
    );

  const genericCategoryRequest =
    isGenericCategoryProductQuery(
      productQuery,
      category
    );

  const nonValueQualityObjectives =
    qualityObjectives.filter(
      objective =>
        ![
          "value",
          "anc",
        ].includes(
          objective.criterion
        )
    );

  if (
    priceObjective &&
    nonValueQualityObjectives.length >
      0
  ) {
    return "BEST_PRODUCT";
  }

  if (priceObjective) {
    return genericCategoryRequest
      ? "RECOMMENDATION"
      : "BEST_OFFER";
  }

  const bestProductSignals = [
    "miglior",
    "migliore",
    "migliori",
    "best",
    "mejor",
  ];

  if (
    bestProductSignals.some(
      signal => q.includes(signal)
    )
  ) {
    return "BEST_PRODUCT";
  }

  const recommendationSignals = [
    "mi serve",
    "ho bisogno",
    "consigliami",
    "cosa mi consigli",
    "cosa consigli",
    "aiutami a scegliere",
    "non so quale scegliere",
    "cerco qualcosa",
    "vorrei qualcosa",
    "mi interessa",
    "per me",
  ];

  const explicitRecommendation =
    recommendationSignals.some(
      signal => q.includes(signal)
    );

  if (explicitRecommendation) {
    return "RECOMMENDATION";
  }

  if (
    qualityObjectives.some(
      objective =>
        objective.criterion !==
        "anc"
    ) &&
    category
  ) {
    return "RECOMMENDATION";
  }

  if (
    genericCategoryRequest &&
    (
      useCase ||
      qualityObjectives.length > 0 ||
      budget !== null
    )
  ) {
    return "RECOMMENDATION";
  }

  if (budget !== null) {
    return "BEST_OFFER";
  }

  return "PRODUCT_SEARCH";
}

// ========================================
// BUDGET
// ========================================

function extractBudget(query) {
  const q = normalizeText(query);

  const patterns = [
    /sotto\s+(\d+(?:[.,]\d+)?)\s*(?:euro|eur)?/,
    /entro\s+(\d+(?:[.,]\d+)?)\s*(?:euro|eur)?/,
    /massimo\s+(\d+(?:[.,]\d+)?)\s*(?:euro|eur)?/,
    /max\s+(\d+(?:[.,]\d+)?)\s*(?:euro|eur)\b/,
    /fino\s+a\s+(\d+(?:[.,]\d+)?)\s*(?:euro|eur)?/,
  ];

  for (const pattern of patterns) {
    const match = q.match(pattern);

    if (match) {
      const value = Number(
        match[1].replace(",", ".")
      );

      if (Number.isFinite(value)) {
        return value;
      }
    }
  }

  return null;
}


// ========================================
// PULIRE QUERY
// ========================================

function cleanProductQuery(query) {
  let q = normalizeText(query);

  const removablePhrases = [
    "piu economico",
    "piu economica",
    "meno caro",
    "meno cara",
    "prezzo piu basso",
    "miglior prezzo",
    "migliore prezzo",
    "migliore offerta",
    "offerta migliore",
    "offerta piu conveniente",
    "piu conveniente",

    "qual e il miglior",
    "qual e la migliore",
    "qual e il migliore",
    "quale e il miglior",
    "quale e la migliore",

    "mi serve",
    "ho bisogno",
    "consigliami",
    "cosa mi consigli",
    "cosa consigli",
    "aiutami a scegliere",
    "non so quale scegliere",
    "cerco qualcosa",
    "vorrei qualcosa",
  ];

  for (const phrase of removablePhrases) {
    q = q.replaceAll(
      phrase,
      " "
    );
  }

  // DANISUA_HARD_REQUIREMENT_QUERY_CLEANER
  const hardRequirementPhrases = [
    "cancellazione attiva del rumore",
    "cancellazione del rumore",
    "cancellazione rumore",
  ];

  for (const phrase of hardRequirementPhrases) {
    q = q.replaceAll(
      phrase,
      " "
    );
  }

  q = q.replace(
    /\banc\b/g,
    " "
  );


  // DANISUA_QUALITY_QUERY_CLEANER
  q = q.replace(
    /\b(?:con\s+)?(?:(?:il|lo|la|i|gli|le)\s+)?(?:miglior|migliore|migliori|best|mejor)\s+(?:telecamera|telecamere|fotocamera|fotocamere|camera|foto|fotografia|fotografie|batteria|autonomia|prestazioni|performance|display|schermo|audio|suono|comfort|comodita|portabilita|peso)\b/g,
    " "
  );

  q = q.replace(
    /\b(?:telecamera|telecamere|fotocamera|fotocamere|camera|foto|fotografia|fotografie|batteria|autonomia|prestazioni|performance|display|schermo|audio|suono|comfort|comodita|portabilita|peso)\s+(?:miglior|migliore|migliori|best|mejor)\b/g,
    " "
  );

  q = q.replace(
    /\b(?:sotto|entro|massimo)\s+\d+(?:[.,]\d+)?\s*(?:euro|eur)?\b|\bmax\s+\d+(?:[.,]\d+)?\s*(?:euro|eur)\b/g,
    " "
  );

  q = q.replace(
    /\bfino\s+a\s+\d+(?:[.,]\d+)?\s*(?:euro|eur)?\b/g,
    " "
  );

  // DANISUA_SEARCH_V2_NEED_CLEANER
  // Le parole che descrivono l'uso guidano il
  // ranking, ma non devono restringere la ricerca
  // testuale del catalogo.
  const needPhrases = [
    "fare foto",
    "fare video",
    "fotocamera",
    "fotocamere",
    "telecamera",
    "telecamere",
    "camera",
    "foto",
    "fotografia",
    "fotografie",
    "video",
    "universita",
    "universitario",
    "universitaria",
    "studio",
    "studiare",
    "studenti",
    "studente",
    "lezioni",
    "gaming",
    "giocare",
    "videogiochi",
    "giochi",
    "lavoro",
    "lavorare",
    "ufficio",
    "professionale",
    "professionista",
    "viaggio",
    "viaggiare",
    "aereo",
    "treno",
    "musica",
    "ascoltare musica",
    "uso quotidiano",
    "tutti i giorni",
    "uso normale",
    "quotidiano",
    "batteria",
    "autonomia",
    "prestazioni",
    "performance",
    "potente",
    "potenza",
    "veloce",
    "velocita",
    "display",
    "schermo",
    "audio",
    "suono",
    "comfort",
    "comodita",
    "portabilita",
    "peso",
    "aggiornamenti",
    "software",
    "economico",
    "economica",
    "conveniente",
    "qualita prezzo",
    "rapporto qualita prezzo",
    "molto spazio",
    "tanto spazio",
    "molta memoria",
    "tanta memoria",
    "android",
    "non voglio iphone",
    "senza iphone",
  ];

  for (const phrase of needPhrases) {
    q = q.replaceAll(
      phrase,
      " "
    );
  }


  const stopWords =
    new Set([
      "voglio",
      "vorrei",
      "trova",
      "trovami",
      "cerca",
      "cercami",
      "dammi",
      "mostrami",
      "per",
      "favore",
      "il",
      "lo",
      "la",
      "i",
      "gli",
      "le",
      "un",
      "uno",
      "una",
      "del",
      "della",
      "dei",
      "delle",
      "di",
      "con",
      "l",
      "d",
      "buona",
      "buono",
      "ottima",
      "ottimo",
      "ma",
      "non",
      "e",
    ]);

  return q
    .split(" ")
    .filter(Boolean)
    .filter(
      word => !stopWords.has(word)
    )
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}


function hasVagueStoragePreference(
  query
) {
  const q =
    normalizeText(query);

  return [
    "molto spazio",
    "tanto spazio",
    "molta memoria",
    "tanta memoria",
  ].some(
    signal =>
      q.includes(signal)
  );
}


function hasDirectComparisonRequest(
  query
) {
  const q =
    normalizeText(query);

  return (
    /\b(?:vs|versus)\b/.test(q) ||
    /\b(?:pixel|iphone|galaxy|redmi|xiaomi|honor|oppo)\b.*\bo\b.*\b(?:pixel|iphone|galaxy|redmi|xiaomi|honor|oppo)\b/.test(q)
  );
}


// ========================================
// QUERY CATALOGO
// ========================================

function buildCatalogQuery(
  rawQuery,
  intent,
  category
) {
  const cleaned =
    cleanProductQuery(
      rawQuery
    );

  if (
    (
      intent === "BEST_PRODUCT" ||
      intent === "RECOMMENDATION"
    ) &&
    category
  ) {
    return isGenericCategoryProductQuery(
      cleaned,
      category
    )
      ? category
      : (
          cleaned ||
          category
        );
  }

  return cleaned;
}

// ========================================
// IDENTITÀ VARIANTE
// ========================================

function getProductKey(product) {
  if (product?.productId) {
    return String(product.productId);
  }

  return [
    normalizeText(product.brand),
    normalizeText(product.model),
    normalizeText(product.storage),
    normalizeText(product.ram),
    normalizeText(product.condition),
  ].join("|");
}


// ========================================
// OFFERTE EQUIVALENTI
// ========================================

function groupEquivalentProducts(
  products
) {
  const groups =
    new Map();

  for (const product of products) {
    const key =
      getProductKey(product);

    if (!groups.has(key)) {
      groups.set(
        key,
        []
      );
    }

    groups
      .get(key)
      .push(product);
  }

  return Array.from(
    groups.values()
  );
}


// ========================================
// LINEA / FAMIGLIA GENERICA
// ========================================

function queryTargetsProductLine(
  query,
  products
) {
  if (
    !Array.isArray(products) ||
    products.length === 0
  ) {
    return false;
  }

  const lineIds =
    uniqueValues(
      products,
      "productLineId"
    );

  if (lineIds.length !== 1) {
    return false;
  }

  const lineNames =
    uniqueValues(
      products,
      "productLineName"
    );

  const brands =
    uniqueValues(
      products,
      "brand"
    );

  const q =
    normalizeText(query);

  const candidates = [
    lineIds[0],
    lineNames[0] || null,
    brands.length === 1 &&
    lineNames.length === 1
      ? brands[0] + " " + lineNames[0]
      : null,
  ]
    .filter(Boolean)
    .map(normalizeText);

  return candidates.includes(q);
}


function queryTargetsCommonFamily(
  query,
  products
) {
  if (
    !Array.isArray(products) ||
    products.length === 0
  ) {
    return false;
  }

  const familyIds =
    uniqueValues(
      products,
      "familyId"
    );

  if (familyIds.length !== 1) {
    return false;
  }

  const familyNames =
    uniqueValues(
      products,
      "familyName"
    );

  const models =
    uniqueValues(
      products,
      "model"
    );

  const brands =
    uniqueValues(
      products,
      "brand"
    );

  const name =
    familyNames.length === 1
      ? familyNames[0]
      : (
          models.length === 1
            ? models[0]
            : null
        );

  if (!name) {
    return false;
  }

  const q =
    normalizeText(query);

  const candidates = [
    name,
    brands.length === 1
      ? brands[0] + " " + name
      : null,
  ]
    .filter(Boolean)
    .map(normalizeText);

  return candidates.includes(q);
}


// ========================================
// FAMIGLIA UNICA
// ========================================

function hasSingleFamily(
  products
) {
  return (
    Array.isArray(products) &&
    products.length > 0 &&
    uniqueValues(
      products,
      "familyId"
    ).length === 1
  );
}


function buildFamilyPriceReady(
  products
) {
  return {
    status:
      "family_price_ready",
    canRecommend: true,
    scope:
      "family",
    message:
      "Ho trovato più varianti compatibili dello stesso modello. Se non hai specificato una preferenza come il colore, privilegio il prezzo totale.",
    missing: [],
    options: {},
    selectedProducts:
      products,
  };
}



// ========================================
// VARIANT DEPTH — PRICE-SHAPING COVERAGE
// ========================================

const PRICE_SHAPING_FIELDS = [
  "storage",
  "ram",
  "condition",
  "connectivity",
];


function getTargetConfigurations(
  family
) {
  if (
    Array.isArray(
      family
        ?.priceShapingConfigurations
    ) &&
    family
      .priceShapingConfigurations
      .length > 0
  ) {
    return family
      .priceShapingConfigurations
      .map(
        configuration =>
          Object.fromEntries(
            PRICE_SHAPING_FIELDS
              .filter(
                field =>
                  configuration
                    ?.[field] != null
              )
              .map(
                field => [
                  field,
                  String(
                    configuration[field]
                  ),
                ]
              )
          )
      )
      .filter(
        configuration =>
          Object.keys(
            configuration
          ).length > 0
      );
  }

  const storages =
    Array.isArray(
      family
        ?.priceShapingDimensions
        ?.storage
    )
      ? family
          .priceShapingDimensions
          .storage
      : [];

  return storages.map(
    storage => ({
      storage:
        String(storage),
    })
  );
}


const VARIANT_MARKET_STATUSES =
  Array.isArray(
    smartphoneVariantMarketState
      ?.statuses
  )
    ? smartphoneVariantMarketState
        .statuses
    : [];


function marketStatusMatchesConfiguration(
  record,
  familyId,
  configuration
) {
  if (
    !record ||
    record.familyId !==
      familyId ||
    !record.configuration
  ) {
    return false;
  }

  return Object.entries(
    configuration
  ).every(
    ([field, value]) =>
      normalizeText(
        record
          .configuration
          ?.[field] ??
        ""
      ) ===
      normalizeText(value)
  );
}


const VARIANT_DEPTH_TARGETS =
  new Map(
    (
      smartphoneCatalogTargets
        ?.families ||
      []
    )
      .map(
        family => [
          family.familyId,
          getTargetConfigurations(
            family
          ),
        ]
      )
      .filter(
        (
          [, configurations]
        ) =>
          configurations.length > 0
      )
  );


function configurationLabel(
  configuration
) {
  return [
    configuration.ram,
    configuration.storage,
    configuration.connectivity,
    configuration.condition,
  ]
    .filter(Boolean)
    .join(" + ");
}


function offerMatchesConfiguration(
  offer,
  configuration
) {
  return Object.entries(
    configuration
  ).every(
    ([field, value]) =>
      normalizeText(
        offer?.[field] ??
        offer
          ?.attributes
          ?.[field] ??
        ""
      ) ===
      normalizeText(value)
  );
}


function queryContainsConfigurationValue(
  query,
  value
) {
  const normalizedQuery =
    normalizeText(query);

  const normalizedValue =
    normalizeText(value);

  if (
    !normalizedQuery ||
    !normalizedValue
  ) {
    return false;
  }

  const escaped =
    normalizedValue.replace(
      /[.*+?^$\{\}()|[\]\\]/g,
      "\\$&"
    );

  return new RegExp(
    `(^|\\s)${escaped}(?=\\s|$)`
  ).test(
    normalizedQuery
  );
}


function getVariantQueryConstraints(
  query,
  configurations
) {
  const constraints = {};

  for (
    const field of
    PRICE_SHAPING_FIELDS
  ) {
    const values =
      [
        ...new Set(
          configurations
            .map(
              configuration =>
                configuration[field]
            )
            .filter(Boolean)
        ),
      ];

    const matches =
      values.filter(
        value =>
          queryContainsConfigurationValue(
            query,
            value
          )
      );

    if (
      matches.length === 1
    ) {
      constraints[field] =
        matches[0];
    }
  }

  return constraints;
}


function configurationMatchesConstraints(
  configuration,
  constraints
) {
  return Object.entries(
    constraints
  ).every(
    ([field, value]) =>
      normalizeText(
        configuration[field]
      ) ===
      normalizeText(value)
  );
}


function buildVariantCoverageMeta(
  query,
  offers
) {
  if (
    !Array.isArray(offers) ||
    offers.length === 0
  ) {
    return null;
  }

  const familyIds =
    uniqueValues(
      offers,
      "familyId"
    );

  if (familyIds.length !== 1) {
    return null;
  }

  const familyId =
    familyIds[0];

  const targetConfigurations =
    VARIANT_DEPTH_TARGETS
      .get(familyId) ||
    [];

  if (
    targetConfigurations.length ===
    0
  ) {
    return null;
  }

  const constraints =
    getVariantQueryConstraints(
      query,
      targetConfigurations
    );

  const requiredConfigurations =
    targetConfigurations
      .filter(
        configuration =>
          configurationMatchesConstraints(
            configuration,
            constraints
          )
      );

  if (
    requiredConfigurations.length ===
    0
  ) {
    return null;
  }

  const standardOffers =
    offers.filter(
      offer =>
        offer.stock !== false &&
        isDefaultComparableOffer(
          offer
        )
    );

  const allCurrentOffers =
    offers.filter(
      offer =>
        offer.stock !== false
    );

  const comparableConfigurations =
    requiredConfigurations
      .filter(
        configuration =>
          standardOffers
            .some(
              offer =>
                offerMatchesConfiguration(
                  offer,
                  configuration
                )
            )
      );

  const marketKnownConfigurations =
    requiredConfigurations
      .filter(
        configuration => {
          const hasCurrentOffer =
            allCurrentOffers
              .some(
                offer =>
                  offerMatchesConfiguration(
                    offer,
                    configuration
                  )
              );

          const hasMarketState =
            VARIANT_MARKET_STATUSES
              .some(
                record =>
                  Boolean(
                    record.verifiedAt
                  ) &&
                  marketStatusMatchesConfiguration(
                    record,
                    familyId,
                    configuration
                  )
              );

          return (
            hasCurrentOffer ||
            hasMarketState
          );
        }
      );

  const conditionalOnlyConfigurations =
    requiredConfigurations
      .filter(
        configuration => {
          const matching =
            allCurrentOffers
              .filter(
                offer =>
                  offerMatchesConfiguration(
                    offer,
                    configuration
                  )
              );

          return (
            matching.length > 0 &&
            matching.every(
              offer =>
                offer.pricing
                  ?.conditional ===
                  true
            )
          );
        }
      );

  const comparableLabels =
    comparableConfigurations.map(
      configurationLabel
    );

  const marketKnownLabels =
    marketKnownConfigurations.map(
      configurationLabel
    );

  const missingConfigurations =
    requiredConfigurations
      .filter(
        configuration =>
          !comparableLabels.includes(
            configurationLabel(
              configuration
            )
          )
      );

  const missingMarketConfigurations =
    requiredConfigurations
      .filter(
        configuration =>
          !marketKnownLabels.includes(
            configurationLabel(
              configuration
            )
          )
      );

  const marketStateRecords =
    VARIANT_MARKET_STATUSES
      .filter(
        record =>
          record.familyId ===
            familyId &&
          Boolean(
            record.verifiedAt
          )
      )
      .filter(
        record =>
          requiredConfigurations
            .some(
              configuration =>
                marketStatusMatchesConfiguration(
                  record,
                  familyId,
                  configuration
                )
            )
      );

  const requiredStorages =
    [
      ...new Set(
        requiredConfigurations
          .map(
            configuration =>
              configuration.storage
          )
          .filter(Boolean)
      ),
    ];

  const coveredStorages =
    [
      ...new Set(
        comparableConfigurations
          .map(
            configuration =>
              configuration.storage
          )
          .filter(Boolean)
      ),
    ];

  const missingStorages =
    requiredStorages
      .filter(
        storage =>
          !coveredStorages
            .includes(storage)
      );

  const comparisonComplete =
    missingConfigurations.length ===
    0;

  const marketComplete =
    missingMarketConfigurations
      .length === 0;

  return {
    tracked: true,
    familyId,
    dimensions:
      [
        ...new Set(
          requiredConfigurations
            .flatMap(
              configuration =>
                Object.keys(
                  configuration
                )
            )
        ),
      ],
    constraints,
    complete:
      comparisonComplete,
    comparisonComplete,
    marketComplete,
    requiredConfigurations,
    coveredConfigurations:
      comparableConfigurations,
    comparableConfigurations,
    marketKnownConfigurations,
    conditionalOnlyConfigurations,
    missingConfigurations,
    missingMarketConfigurations,
    marketStateRecords,
    requiredConfigurationLabels:
      requiredConfigurations
        .map(
          configurationLabel
        ),
    coveredConfigurationLabels:
      comparableLabels,
    comparableConfigurationLabels:
      comparableLabels,
    marketKnownConfigurationLabels:
      marketKnownLabels,
    conditionalOnlyConfigurationLabels:
      conditionalOnlyConfigurations
        .map(
          configurationLabel
        ),
    missingConfigurationLabels:
      missingConfigurations
        .map(
          configurationLabel
        ),
    missingMarketConfigurationLabels:
      missingMarketConfigurations
        .map(
          configurationLabel
        ),
    requiredStorages,
    coveredStorages,
    missingStorages,
  };
}

function shouldReportVariantCoverage(
  offers
) {
  return hasSingleFamily(
    offers
  );
}


function attachVariantCoverage(
  recommendation,
  variantCoverage
) {
  if (
    !recommendation ||
    !variantCoverage
  ) {
    return recommendation;
  }

  const comparisonComplete =
    variantCoverage
      .comparisonComplete ===
      true;

  const marketComplete =
    variantCoverage
      .marketComplete ===
      true;

  let suffix = "";

  if (comparisonComplete) {
    suffix =
      " Copertura prezzi comparabili completa per le configurazioni monitorate.";
  } else if (marketComplete) {
    suffix =
      " Copertura di mercato completa, ma il confronto prezzi standard è parziale per: " +
      variantCoverage
        .missingConfigurationLabels
        .join(", ") +
      ".";
  } else {
    suffix =
      " Copertura di mercato ancora incompleta per: " +
      variantCoverage
        .missingMarketConfigurationLabels
        .join(", ") +
      ".";
  }

  return {
    ...recommendation,
    comparisonCompleteness:
      comparisonComplete
        ? "complete"
        : "partial",
    marketCompleteness:
      marketComplete
        ? "complete"
        : "partial",
    variantCoverage,
    message:
      (
        recommendation.message ||
        ""
      ) +
      suffix,
  };
}

// PRODUCT SEARCH
// ========================================

function analyzeProductSearch(
  query,
  products
) {
  if (
    !query ||
    !query.trim()
  ) {
    return {
      status: "empty",
      canRecommend: false,
      message:
        "Scrivi il prodotto che stai cercando.",
      missing: [],
      options: {},
      selectedProducts: [],
    };
  }

  if (
    !Array.isArray(products) ||
    products.length === 0
  ) {
    return {
      status: "not_found",
      canRecommend: false,
      message:
        "Non ho trovato prodotti corrispondenti alla ricerca.",
      missing: [],
      options: {},
      selectedProducts: [],
    };
  }

  const groups =
    groupEquivalentProducts(
      products
    );

  if (groups.length === 1) {
    return {
      status: "specific",
      canRecommend: true,
      scope: "exact_product",
      message:
        "Ho identificato il prodotto. Posso confrontare i prezzi disponibili tra i negozi.",
      missing: [],
      options: {},
      selectedProducts:
        groups[0],
    };
  }

  if (
    queryTargetsProductLine(
      query,
      products
    )
  ) {
    return {
      status: "product_line_ready",
      canRecommend: true,
      scope: "product_line",
      message:
        "Richiesta generica sulla linea: confronto le opzioni compatibili e privilegio il prezzo totale.",
      missing: [],
      options: {},
      selectedProducts:
        products,
    };
  }

  if (
    queryTargetsCommonFamily(
      query,
      products
    )
  ) {
    return {
      status: "family_price_ready",
      canRecommend: true,
      scope: "family",
      message:
        "Hai indicato il modello ma non una variante precisa: confronto le varianti compatibili e privilegio il prezzo.",
      missing: [],
      options: {},
      selectedProducts:
        products,
    };
  }

  const models =
    uniqueValues(
      products,
      "model"
    );

  const matchingModels =
    matchSpecificModels(query, models);

  if (
    matchingModels.length !== 1
  ) {
    return {
      status:
        "needs_clarification",
      canRecommend: false,
      message:
        "La ricerca è troppo generica. Specifica il modello che stai cercando.",
      missing: [
        "model"
      ],
      options: {
        models,
      },
      selectedProducts: [],
    };
  }

  const selectedModel =
    matchingModels[0];

  const modelProducts =
    products.filter(
      product =>
        normalizeText(
          product.model
        ) ===
        normalizeText(
          selectedModel
        )
    );

  const storages =
    uniqueValues(
      modelProducts,
      "storage"
    );

  if (storages.length > 1) {
    const matchingStorages =
      storages.filter(
        storage =>
          queryContains(
            query,
            storage
          )
      );

    if (
      matchingStorages.length !== 1
    ) {
      // DANISUA_CONVERSATIONAL_DEFAULTS
      // Se l'utente indica un modello/famiglia ma non specifica
      // la capacità, non interrompiamo la ricerca con una domanda:
      // confrontiamo le varianti disponibili e privilegiamo il prezzo.
      // Le preferenze esplicitamente vaghe (es. "molto spazio")
      // vengono gestite prima in /search e possono ancora richiedere
      // un chiarimento.
      if (
        hasSingleFamily(
          modelProducts
        )
      ) {
        return buildFamilyPriceReady(
          modelProducts
        );
      }

      return {
        status:
          "needs_clarification",
        canRecommend: false,
        message:
          `Ho trovato diverse versioni di ${selectedModel}. Quale capacitÃ  vuoi?`,
        missing: [
          "storage"
        ],
        options: {
          model:
            selectedModel,
          storages,
        },
        selectedProducts: [],
      };
    }

    const selectedStorage =
      matchingStorages[0];

    const storageProducts =
      modelProducts.filter(
        product =>
          normalizeText(
            product.storage
          ) ===
          normalizeText(
            selectedStorage
          )
      );

    const finalGroups =
      groupEquivalentProducts(
        storageProducts
      );

    if (
      finalGroups.length === 1
    ) {
      return {
        status: "specific",
        canRecommend: true,
        scope: "exact_product",
        message:
          "Ho identificato il prodotto. Posso confrontare i prezzi disponibili tra i negozi.",
        missing: [],
        options: {},
        selectedProducts:
          finalGroups[0],
      };
    }

    if (
      hasSingleFamily(
        storageProducts
      )
    ) {
      return buildFamilyPriceReady(
        storageProducts
      );
    }
  }

  const finalGroups =
    groupEquivalentProducts(
      modelProducts
    );

  if (
    finalGroups.length === 1
  ) {
    return {
      status: "specific",
      canRecommend: true,
      scope: "exact_product",
      message:
        "Ho identificato il prodotto. Posso confrontare i prezzi disponibili tra i negozi.",
      missing: [],
      options: {},
      selectedProducts:
        finalGroups[0],
    };
  }

  if (
    hasSingleFamily(
      modelProducts
    )
  ) {
    return buildFamilyPriceReady(
      modelProducts
    );
  }

  return {
    status:
      "needs_clarification",
    canRecommend: false,
    message:
      "Ho trovato più versioni del prodotto. Specifica meglio la configurazione.",
    missing: [
      "configuration"
    ],
    options: {},
    selectedProducts: [],
  };
}


// ========================================
// BEST OFFER
// ========================================

function analyzeBestOffer(
  query,
  products
) {
  if (
    !Array.isArray(products) ||
    products.length === 0
  ) {
    return {
      status: "not_found",
      canRecommend: false,
      message:
        "Non ho trovato prezzi disponibili per questo prodotto.",
      missing: [],
      options: {},
      selectedProducts: [],
    };
  }

  if (
    queryTargetsProductLine(
      query,
      products
    )
  ) {
    return {
      status: "best_offer_ready",
      canRecommend: true,
      scope: "product_line",
      message:
        "Confronto i modelli compatibili della linea e cerco il prezzo totale più basso.",
      missing: [],
      options: {},
      selectedProducts:
        products,
    };
  }

  if (
    queryTargetsCommonFamily(
      query,
      products
    )
  ) {
    return {
      status: "best_offer_ready",
      canRecommend: true,
      scope: "family",
      message:
        "Confronto le varianti compatibili del modello e cerco il prezzo totale più basso.",
      missing: [],
      options: {},
      selectedProducts:
        products,
    };
  }

  const models =
    uniqueValues(
      products,
      "model"
    );

  let selectedProducts =
    products;

  if (models.length > 1) {
    const matchingModels =
      matchSpecificModels(query, models);

    if (
      matchingModels.length !== 1
    ) {
      return {
        status:
          "needs_clarification",
        canRecommend: false,
        message:
          "Ho trovato diversi modelli. Quale vuoi acquistare?",
        missing: [
          "model"
        ],
        options: {
          models,
        },
        selectedProducts: [],
      };
    }

    const selectedModel =
      matchingModels[0];

    selectedProducts =
      products.filter(
        product =>
          normalizeText(
            product.model
          ) ===
          normalizeText(
            selectedModel
          )
      );
  }

  return {
    status:
      "best_offer_ready",
    canRecommend: true,
    message:
      "Ho identificato il prodotto e posso cercare il prezzo più conveniente tra le varianti disponibili.",
    missing: [],
    options: {},
    selectedProducts,
  };
}


// ========================================
// FILTRARE FAMIGLIE PER BUDGET
// ========================================

function filterFamiliesByBudget(
  families,
  budget
) {
  if (
    typeof budget !== "number" ||
    !Number.isFinite(budget)
  ) {
    return families;
  }

  return families.filter(
    family => {
      const bestOffer =
        getLowestOffer(
          family
        );

      const decisionCost =
        getOfferDecisionCost(
          bestOffer
        );

      return (
        bestOffer &&
        typeof decisionCost ===
          "number" &&
        Number.isFinite(
          decisionCost
        ) &&
        decisionCost <=
          budget
      );
    }
  );
}


// ========================================
// OFFERTE DELLE FAMIGLIE
// ========================================

function offersForFamilies(
  offers,
  families
) {
  const ids =
    new Set(
      families.map(
        family =>
          family.familyId
      )
    );

  return offers.filter(
    offer =>
      ids.has(
        offer.familyId ||
        offer.productId
      )
  );
}


// ========================================
// BEST PRODUCT
// ========================================

function analyzeBestProduct(
  offers,
  {
    budget = null,
    objectives = [],
    priceObjective = false,
    valueRequested = false,
  } = {}
) {
  if (
    !Array.isArray(offers) ||
    offers.length === 0
  ) {
    return {
      status: "not_found",
      canRecommend: false,
      message:
        "Non ho trovato prodotti compatibili con questa ricerca.",
      selectedOffers: [],
      ranking: {
        level: "family",
        mode: null,
        criteria: [],
        candidates: 0,
        ranked: [],
      },
    };
  }

  let families =
    getUniqueFamilies(
      offers
    );

  families =
    filterFamiliesByBudget(
      families,
      budget
    );

  if (
    families.length === 0
  ) {
    return {
      status:
        "no_products_in_budget",
      canRecommend: false,
      message:
        budget !== null
          ? `Non ho trovato prodotti disponibili entro ${budget} €.`
          : "Non ho trovato prodotti compatibili.",
      selectedOffers: [],
      ranking: {
        level: "family",
        mode: null,
        criteria:
          objectives.map(
            item =>
              item.criterion
          ),
        candidates: 0,
        ranked: [],
      },
    };
  }

  const selectedOffers =
    offersForFamilies(
      offers,
      families
    );

  let ranked = [];
  let mode = null;

  if (
    (
      priceObjective ||
      valueRequested
    ) &&
    objectives.length === 1
  ) {
    mode =
      "quality_and_price";

    ranked =
      rankQualityAndPrice(
        families,
        {
          criterion:
            objectives[0]
              .criterion,
          qualityWeight:
            0.7,
          priceWeight:
            0.3,
        }
      );
  }

  else if (
    valueRequested &&
    objectives.length > 1
  ) {
    mode =
      "multi_criteria_and_price";

    ranked =
      rankObjectivesAndPrice(
        families,
        objectives,
        {
          qualityWeight:
            0.7,
          priceWeight:
            0.3,
        }
      );
  }

  else if (
    objectives.length > 1
  ) {
    mode =
      "multi_criteria";

    ranked =
      rankByObjectives(
        families,
        objectives
      );
  }

  else if (
    objectives.length === 1
  ) {
    mode =
      "single_criterion";

    ranked =
      rankByCriterion(
        families,
        objectives[0]
          .criterion
      );
  }

  else {
    mode =
      "overall";

    ranked =
      rankByCriterion(
        families,
        "overall"
      );
  }

  if (
    ranked.length === 0
  ) {
    return {
      status:
        "knowledge_insufficient",
      canRecommend: false,
      message:
        "Ho trovato prodotti compatibili, ma non ho ancora dati verificati sufficienti per stabilire quale sia il migliore.",
      selectedOffers,
      ranking: {
        level: "family",
        mode,
        criteria:
          objectives.length > 0
            ? objectives.map(
                item =>
                  item.criterion
              )
            : [
                "overall"
              ],
        priceObjective,
        candidates:
          families.length,
        ranked: [],
      },
    };
  }

  const winner =
    ranked[0];

  const bestOffer =
    getLowestOffer(
      winner
    );

  const offerOutcome =
    finalizeOfferOutcome({
      status:
        "best_product_ready",
      canRecommend:
        true,
      message:
        "Ho confrontato i modelli utilizzando i criteri disponibili e ho poi cercato la variante con l'offerta più conveniente.",
      bestOffer,
      resultCount:
        selectedOffers.length,
    });

  return {
    status:
      offerOutcome.status,
    canRecommend:
      offerOutcome
        .canRecommend,
    message:
      offerOutcome.message,
    selectedOffers,
    winner,
    bestOffer,
    ranking: {
      level:
        "family",
      mode,
      criteria:
        objectives.length > 0
          ? objectives.map(
              item =>
                item.criterion
            )
          : [
              "overall"
            ],
      priceObjective,
      candidates:
        families.length,
      ranked:
        ranked.map(
          family => {
            const familyBestOffer =
              getLowestOffer(
                family
              );

            return {
              familyId:
                family.familyId,
              title:
                family.title,
              score:
                family.ranking
                  ?.score ??
                null,
              criterion:
                family.ranking
                  ?.criterion ??
                null,
              selectedVariant:
                familyBestOffer
                  ?.productId ??
                null,
              lowestPrice:
                familyBestOffer
                  ?.offer_price ??
                null,
              currency:
                familyBestOffer
                  ?.currency ??
                "EUR",
            };
          }
        ),
    },
  };
}


// ========================================
// COPERTURA DATI RECOMMENDATION
//
// Un criterio può avere copertura:
// - completa: tutte le famiglie hanno dati
// - parziale: alcune famiglie hanno dati
// - assente: nessuna famiglia ha dati
//
// La copertura parziale NON trasforma i
// prodotti senza dati in prodotti peggiori.
// Vengono esclusi solo dal ranking e la
// risposta lo dichiara esplicitamente.
// ========================================

function analyzeRecommendationCoverage(
  offers,
  objectives
) {
  const families =
    getUniqueFamilies(
      offers
    );

  const supportedObjectives = [];
  const unsupportedObjectives = [];
  const partialObjectives = [];

  for (
    const objective of
    objectives || []
  ) {
    const criterion =
      objective.criterion;

    if (!criterion) {
      continue;
    }

    const scoredFamilies =
      families.filter(
        family =>
          getFamilyScore(
            family,
            criterion
          ) !== null
      ).length;

    const coverage = {
      criterion,
      weight:
        objective.weight || 1,
      source:
        objective.source ||
        null,
      scoredFamilies,
      totalFamilies:
        families.length,
      partial:
        scoredFamilies > 0 &&
        scoredFamilies <
          families.length,
    };

    if (scoredFamilies > 0) {
      supportedObjectives.push({
        criterion,
        weight:
          objective.weight || 1,
        source:
          objective.source ||
          null,
      });

      if (
        scoredFamilies <
        families.length
      ) {
        partialObjectives.push(
          coverage
        );
      }
    } else {
      unsupportedObjectives.push(
        coverage
      );
    }
  }

  return {
    families:
      families.length,
    supportedObjectives,
    unsupportedObjectives,
    partialObjectives,
  };
}


function isExplicitRecommendationObjective(
  objective
) {
  return (
    objective?.source ===
      "explicit" ||
    objective?.source ===
      "use_case+explicit"
  );
}


function getRankableFamiliesForObjectives(
  families,
  objectives
) {
  if (
    !Array.isArray(families) ||
    families.length === 0
  ) {
    return [];
  }

  const criteria =
    (objectives || [])
      .map(
        objective =>
          objective?.criterion
      )
      .filter(Boolean);

  if (criteria.length === 0) {
    return [];
  }

  return families.filter(
    family =>
      criteria.every(
        criterion =>
          getFamilyScore(
            family,
            criterion
          ) !== null
      )
  );
}


// ========================================
// RECOMMENDATION
// ========================================

function analyzeRecommendation(
  query,
  offers,
  {
    budget = null,
    category = null,
    explicitObjectives = [],
  } = {}
) {
  const need =
    analyzeRecommendationNeed(
      query,
      {
        category,
        explicitObjectives,
      }
    );

  if (!need.canRank) {
    return {
      status:
        need.status,
      canRecommend: false,
      message:
        need.message,
      need,
      dataCoverage: {
        families: 0,
        supportedObjectives: [],
        unsupportedObjectives: [],
        rankingObjectives: [],
        requiredExplicitObjectives: [],
        missingExplicitObjectives: [],
      },
      selectedOffers: [],
      winner: null,
      bestOffer: null,
      ranking: null,
    };
  }

  if (
    !Array.isArray(offers) ||
    offers.length === 0
  ) {
    return {
      status: "not_found",
      canRecommend: false,
      message:
        "Non ho trovato prodotti disponibili per questa categoria.",
      need,
      dataCoverage: {
        families: 0,
        supportedObjectives: [],
        unsupportedObjectives: [],
        rankingObjectives: [],
        requiredExplicitObjectives: [],
        missingExplicitObjectives: [],
      },
      selectedOffers: [],
      winner: null,
      bestOffer: null,
      ranking: null,
    };
  }

  let families =
    getUniqueFamilies(
      offers
    );

  families =
    filterFamiliesByBudget(
      families,
      budget
    );

  if (
    families.length === 0
  ) {
    return {
      status:
        "no_products_in_budget",
      canRecommend: false,
      message:
        budget !== null
          ? `Ho capito cosa ti serve, ma non ho trovato prodotti disponibili entro ${budget} €.`
          : "Non ho trovato prodotti compatibili.",
      need,
      dataCoverage: {
        families: 0,
        supportedObjectives: [],
        unsupportedObjectives: [],
        rankingObjectives: [],
        requiredExplicitObjectives:
          need.objectives
            .filter(
              isExplicitRecommendationObjective
            ),
        missingExplicitObjectives: [],
      },
      selectedOffers: [],
      winner: null,
      bestOffer: null,
      ranking: {
        level: "family",
        mode:
          "recommendation",
        criteria:
          need.objectives.map(
            item =>
              item.criterion
          ),
        candidates: 0,
        ranked: [],
      },
    };
  }

  const eligibleOffers =
    offersForFamilies(
      offers,
      families
    );

  const dataCoverage =
    analyzeRecommendationCoverage(
      eligibleOffers,
      need.objectives
    );

  const explicitObjectivesForRanking =
    need.objectives.filter(
      isExplicitRecommendationObjective
    );

  const valueRequested =
    explicitObjectivesForRanking.some(
      objective =>
        objective.criterion ===
        "value"
    );

  const requiredExplicitObjectives =
    explicitObjectivesForRanking
      .filter(
        objective =>
          objective.criterion !==
          "value"
      );

  if (
    valueRequested &&
    requiredExplicitObjectives.length === 0
  ) {
    return {
      status:
        "needs_value_dimension",
      canRecommend: false,
      message:
        "Per trovare un telefono economico ma buono, dimmi cosa conta di più per te: fotocamera, batteria o prestazioni.",
      need,
      dataCoverage: {
        families:
          families.length,
        supportedObjectives: [],
        unsupportedObjectives: [],
        rankingObjectives: [],
        requiredExplicitObjectives: [],
        missingExplicitObjectives: [],
        valueRequested: true,
      },
      selectedOffers:
        eligibleOffers,
      compatibleOffers:
        eligibleOffers,
      winner: null,
      bestOffer: null,
      ranking: null,
    };
  }

  const supportedCriteria =
    new Set(
      dataCoverage
        .supportedObjectives
        .map(
          objective =>
            objective.criterion
        )
    );

  const missingExplicitObjectives =
    requiredExplicitObjectives
      .filter(
        objective =>
          !supportedCriteria.has(
            objective.criterion
          )
      );

  // Regola di fiducia:
  // se l'utente nomina un criterio (camera,
  // batteria, performance, ecc.), quel criterio
  // non può essere sostituito da criteri secondari
  // inferiti dal caso d'uso.
  const rankingObjectives =
    requiredExplicitObjectives.length > 0
      ? requiredExplicitObjectives
          .filter(
            objective =>
              supportedCriteria.has(
                objective.criterion
              )
          )
      : dataCoverage
          .supportedObjectives;

  const rankableFamilies =
    getRankableFamiliesForObjectives(
      families,
      rankingObjectives
    );

  const rankableOffers =
    offersForFamilies(
      eligibleOffers,
      rankableFamilies
    );

  const enrichedCoverage = {
    ...dataCoverage,
    rankingObjectives,
    requiredExplicitObjectives,
    missingExplicitObjectives,
    valueRequested,
    rankableFamilies:
      rankableFamilies.length,
    excludedFamilies:
      Math.max(
        0,
        families.length -
          rankableFamilies.length
      ),
  };

  if (
    missingExplicitObjectives
      .length > 0
  ) {
    const missing =
      missingExplicitObjectives
        .map(
          objective =>
            objective.criterion
        )
        .join(", ");

    return {
      status:
        "knowledge_insufficient",
      canRecommend: false,
      message:
        "Ho trovato prodotti compatibili, ma non ho ancora dati comparabili verificati sufficienti per il criterio che hai indicato: " +
        missing +
        ". Non userò criteri secondari al suo posto.",
      need,
      dataCoverage:
        enrichedCoverage,
      selectedOffers:
        eligibleOffers,
      compatibleOffers:
        eligibleOffers,
      winner: null,
      bestOffer: null,
      ranking: {
        level: "family",
        mode:
          "recommendation",
        criteria:
          requiredExplicitObjectives
            .map(
              item =>
                item.criterion
            ),
        candidates:
          families.length,
        ranked: [],
      },
    };
  }

  if (
    rankingObjectives.length === 0 ||
    rankableFamilies.length === 0
  ) {
    return {
      status:
        "knowledge_insufficient",
      canRecommend: false,
      message:
        "Ho capito le tue esigenze e ho trovato prodotti compatibili, ma non ho ancora dati verificati sufficienti per confrontarli in modo affidabile.",
      need,
      dataCoverage:
        enrichedCoverage,
      selectedOffers:
        eligibleOffers,
      compatibleOffers:
        eligibleOffers,
      winner: null,
      bestOffer: null,
      ranking: {
        level: "family",
        mode:
          "recommendation",
        criteria:
          rankingObjectives.map(
            item =>
              item.criterion
          ),
        candidates:
          families.length,
        ranked: [],
      },
    };
  }

  const productAnalysis =
    analyzeBestProduct(
      rankableOffers,
      {
        budget: null,
        objectives:
          rankingObjectives,
        priceObjective:
          false,
        valueRequested,
      }
    );

  return {
    ...productAnalysis,
    compatibleOffers:
      eligibleOffers,
    need,
    dataCoverage:
      enrichedCoverage,
  };
}

// ========================================
// PREZZO PIÙ BASSO
// ========================================

function pickBestOffer(
  products
) {
  if (
    !Array.isArray(products) ||
    products.length === 0
  ) {
    return null;
  }

  return getOfferSelection(
    products
  ).bestOffer;
}


// ========================================
// METADATI COSTO FINALE
// ========================================

function buildCostRecommendationMeta(
  bestOffer,
  offers
) {
  const comparableOffers =
    Array.isArray(offers)
      ? offers.filter(
          offer =>
            isDefaultComparableOffer(
              offer
            )
        )
      : [];

  const selection =
    getOfferSelection(
      comparableOffers
    );

  const selected =
    bestOffer ||
    selection.bestOffer;

  const finalCost =
    selected
      ?.costComparison
      ?.finalCost ??
    getKnownFinalCost(
      selected
    );

  const confirmedFinalCost =
    selected
      ?.costComparison
      ?.confirmedFinalCost ===
        true;

  const shippingKnown =
    typeof selected
      ?.shipping_price ===
      "number" &&
    Number.isFinite(
      selected.shipping_price
    );

  const unknownShippingOffers =
    comparableOffers.filter(
      offer =>
        getKnownFinalCost(
          offer
        ) === null
    ).length;

  let savingsVsNextOffer = 0;

  if (
    confirmedFinalCost &&
    comparableOffers.length > 1 &&
    unknownShippingOffers === 0
  ) {
    const totals =
      comparableOffers
        .map(
          offer =>
            getKnownFinalCost(
              offer
            )
        )
        .filter(
          value =>
            typeof value ===
              "number" &&
            Number.isFinite(
              value
            )
        )
        .sort(
          (a, b) =>
            a - b
        );

    if (
      totals.length > 1
    ) {
      savingsVsNextOffer =
        Number(
          (
            totals[1] -
            totals[0]
          ).toFixed(2)
        );
    }
  }

  return {
    price:
      selected
        ?.offer_price ??
      null,

    shippingPrice:
      shippingKnown
        ? selected
            .shipping_price
        : null,

    finalCost:
      confirmedFinalCost &&
      typeof finalCost ===
        "number"
        ? finalCost
        : null,

    shippingKnown,

    finalCostConfirmed:
      confirmedFinalCost,

    comparisonMode:
      selected
        ?.costComparison
        ?.mode ||
      selection.mode,

    unknownShippingOffers,

    savingsVsNextOffer:
      savingsVsNextOffer > 0
        ? savingsVsNextOffer
        : 0,
  };
}


function buildCostComparisonMessage(
  meta,
  comparedOffers
) {
  if (
    comparedOffers <= 1
  ) {
    return meta
      .finalCostConfirmed
        ? "Ho trovato una sola offerta: il costo finale verificato include anche la spedizione."
        : "Ho trovato una sola offerta, ma la spedizione non è ancora disponibile: il costo finale resta da verificare.";
  }

  if (
    meta.finalCostConfirmed &&
    meta.unknownShippingOffers ===
      0
  ) {
    return `Questa è l'offerta con il costo finale più basso tra ${comparedOffers} offerte comparabili, includendo la spedizione.`;
  }

  if (
    meta.finalCostConfirmed
  ) {
    return "Questa offerta ha un costo finale verificato che resta più basso anche rispetto al prezzo base delle offerte con spedizione non disponibile.";
  }

  return "Questa offerta ha il prezzo indicato più basso, ma non posso confermare il costo finale perché la spedizione non è disponibile per tutte le offerte.";
}


// ========================================
// RACCOMANDAZIONE OFFERTE EQUIVALENTI
// ========================================

function buildEquivalentRecommendation(
  bestOffer,
  comparableOffers
) {
  if (!bestOffer) {
    return null;
  }

  const cost =
    buildCostRecommendationMeta(
      bestOffer,
      comparableOffers
    );

  return {
    reason:
      "lowest_price_equivalent_offers",
    store:
      bestOffer.store,
    price:
      bestOffer.offer_price,
    currency:
      bestOffer.currency ||
      "EUR",
    comparedOffers:
      comparableOffers.length,
    ...cost,
    message:
      buildCostComparisonMessage(
        cost,
        comparableOffers.length
      ),
  };
}


// ========================================
// RACCOMANDAZIONE GENERICA PRICE-FIRST
// ========================================

function buildGenericPriceRecommendation(
  bestOffer,
  offers,
  scope
) {
  if (!bestOffer) {
    return null;
  }

  const scopePhrase =
    scope === "product_line"
      ? "sulla linea"
      : "sul modello";

  const cost =
    buildCostRecommendationMeta(
      bestOffer,
      offers
    );

  return {
    reason:
      "generic_price_first",
    comparisonScope:
      scope,
    store:
      bestOffer.store,
    price:
      bestOffer.offer_price,
    currency:
      bestOffer.currency ||
      "EUR",
    comparedOffers:
      offers.length,
    selectedVariant: {
      productId:
        bestOffer.productId ||
        null,
      familyId:
        bestOffer.familyId ||
        null,
      productLineId:
        bestOffer.productLineId ||
        null,
      model:
        bestOffer.model ||
        null,
      storage:
        bestOffer.storage ||
        null,
      ram:
        bestOffer.ram ||
        null,
      condition:
        bestOffer.condition ||
        null,
      color:
        bestOffer.color ||
        null,
    },
    ...cost,
    message:
      "Richiesta generica " +
      scopePhrase +
      ". " +
      buildCostComparisonMessage(
        cost,
        offers.length
      ),
  };
}


// ========================================
// RACCOMANDAZIONE BEST OFFER
// ========================================

function buildBestOfferRecommendation(
  bestOffer,
  offers
) {
  if (!bestOffer) {
    return null;
  }

  const cost =
    buildCostRecommendationMeta(
      bestOffer,
      offers
    );

  return {
    reason:
      "lowest_price_requested",
    store:
      bestOffer.store,
    price:
      bestOffer.offer_price,
    currency:
      bestOffer.currency ||
      "EUR",
    comparedOffers:
      offers.length,

    selectedVariant: {
      productId:
        bestOffer.productId ||
        null,
      familyId:
        bestOffer.familyId ||
        null,
      model:
        bestOffer.model ||
        null,
      storage:
        bestOffer.storage ||
        null,
      ram:
        bestOffer.ram ||
        null,
      condition:
        bestOffer.condition ||
        null,
      color:
        bestOffer.color ||
        null,
    },

    ...cost,

    message:
      buildCostComparisonMessage(
        cost,
        offers.length
      ),
  };
}


// ========================================
// SPIEGAZIONE RACCOMANDAZIONE
// ========================================

const CRITERION_LABELS = {
  camera: "fotocamera",
  battery: "batteria",
  performance: "prestazioni",
  display: "display",
  software: "software",
  value: "rapporto qualità/prezzo",
  sound: "audio",
  anc: "cancellazione del rumore",
  comfort: "comfort",
  portability: "portabilità",
  overall: "valutazione generale",
};

function getKnowledgeSource(knowledge, sourceId) {
  if (!sourceId || !Array.isArray(knowledge?.sources)) {
    return null;
  }
  return knowledge.sources.find(source => source?.id === sourceId) || null;
}

function buildRankingEvidence(winner, bestOffer) {
  const knowledge = bestOffer?.knowledge;
  const used =
    Array.isArray(
      winner?.ranking
        ?.usedCriteria
    )
      ? winner.ranking.usedCriteria
      : (
          winner?.ranking
            ?.criterion &&
          winner.ranking
            .criterion !==
            "multi" &&
          typeof winner.ranking
            ?.score ===
            "number"
            ? [
                {
                  criterion:
                    winner.ranking
                      .criterion,
                  rawScore:
                    winner.ranking
                      .score,
                  normalizedScore:
                    winner.ranking
                      .normalizedScore ??
                    null,
                },
              ]
            : []
        );
  if (!knowledge || used.length === 0) {
    return [];
  }
  return used.map(item => {
    const criterion = item?.criterion;
    if (!criterion) {
      return null;
    }
    const meta = knowledge?.scoreMeta?.[criterion] || null;
    const evidence = Array.isArray(knowledge?.evidence)
      ? knowledge.evidence.find(entry =>
          entry?.criterion === criterion &&
          entry?.rankingEligible !== false &&
          (typeof item.rawScore !== "number" || entry?.score === item.rawScore)
        )
      : null;
    const sourceId = meta?.sourceId || evidence?.sourceId || null;
    const source = getKnowledgeSource(knowledge, sourceId);
    return {
      criterion,
      label: CRITERION_LABELS[criterion] || criterion,
      score: typeof item.rawScore === "number" ? item.rawScore : null,
      normalizedScore: typeof item.normalizedScore === "number" ? item.normalizedScore : null,
      protocol: meta?.protocol || evidence?.protocol || null,
      unit: meta?.unit || evidence?.unit || null,
      sourceId,
      sourceName: source?.name || null,
      sourceUrl: source?.url || null,
    };
  }).filter(Boolean);
}

function buildVerifiedFactHighlights(bestOffer) {
  const knowledge = bestOffer?.knowledge;
  const facts = knowledge?.facts;
  if (!facts || typeof facts !== "object") {
    return [];
  }
  const highlights = [];
  const push = (key, label, value) => {
    if (value === null || value === undefined || value === "") {
      return;
    }
    highlights.push({ key, label, value: String(value), usedForRanking: false });
  };
  if (typeof facts?.camera?.mainMp === "number") {
    push("camera", "Fotocamera principale", facts.camera.mainMp + " MP");
  }
  if (typeof facts?.battery?.capacityMah === "number") {
    push("battery", "Batteria", facts.battery.capacityMah + " mAh");
  }
  const supportYears = facts?.software?.supportYears ??
    facts?.software?.minimumSupportYears ??
    facts?.software?.securityUpdateYears ?? null;
  if (typeof supportYears === "number") {
    push("software", "Supporto software dichiarato", supportYears + " anni");
  }
  const refreshRate = facts?.display?.refreshHz ?? facts?.display?.refreshHzMax ?? null;
  if (typeof refreshRate === "number") {
    push("display", "Refresh rate display", "fino a " + refreshRate + " Hz");
  }
  if (facts?.performance?.chip) {
    push("performance", "Chip", facts.performance.chip);
  }
  return highlights.slice(0, 4);
}

function getRecommendationConfidence(partialCriteria, missingCriteria, excludedFamilies) {
  if (missingCriteria.length === 0 && partialCriteria.length === 0 && excludedFamilies === 0) {
    return "high";
  }
  return "medium";
}

// ========================================
// RACCOMANDAZIONE BEST PRODUCT
// ========================================

function buildBestProductRecommendation(
  winner,
  bestOffer,
  ranking
) {
  if (
    !winner ||
    !bestOffer
  ) {
    return null;
  }

  const cost =
    buildCostRecommendationMeta(
      bestOffer,
      winner.offers ||
        [
          bestOffer,
        ]
    );

  const rankingEvidence =
    buildRankingEvidence(
      winner,
      bestOffer
    );

  const verifiedFacts =
    buildVerifiedFactHighlights(
      bestOffer
    );

  return {
    reason:
      "best_product",

    familyId:
      winner.familyId,

    title:
      winner.title,

    selectedVariant:
      bestOffer.productId,

    rankingScore:
      winner.ranking
        ?.score ??
      null,

    rankingMode:
      ranking?.mode ??
      null,

    criteria:
      ranking?.criteria ||
      [],

    rankingEvidence,

    verifiedFacts,

    store:
      bestOffer.store,

    price:
      bestOffer.offer_price,

    currency:
      bestOffer.currency ||
      "EUR",

    ...cost,

    message:
      "Questo modello risulta il più adatto secondo i criteri disponibili. " +
      buildCostComparisonMessage(
        cost,
        winner.offers
          ?.length ||
        1
      ),
  };
}


// ========================================
// RACCOMANDAZIONE BASATA SUL BISOGNO
// ========================================

function buildNeedRecommendation(
  analysis
) {
  const winner =
    analysis?.winner;

  const bestOffer =
    analysis?.bestOffer;

  if (
    !winner ||
    !bestOffer
  ) {
    return null;
  }

  const usedCriteria =
    (
      analysis
        ?.dataCoverage
        ?.rankingObjectives ||
      analysis
        ?.dataCoverage
        ?.supportedObjectives ||
      []
    )
      .map(
        item =>
          item.criterion
      );

  const missingCriteria =
    analysis
      ?.dataCoverage
      ?.unsupportedObjectives
      ?.map(
        item =>
          item.criterion
      ) || [];

  const partialCriteria =
    analysis
      ?.dataCoverage
      ?.partialObjectives
      ?.map(
        item =>
          item.criterion
      ) || [];

  const excludedFamilies =
    analysis
      ?.dataCoverage
      ?.excludedFamilies ||
    0;

  const offerCost =
    buildCostRecommendationMeta(
      bestOffer,
      winner.offers ||
        [
          bestOffer,
        ]
    );

  const rankingEvidence =
    buildRankingEvidence(
      winner,
      bestOffer
    );

  const verifiedFacts =
    buildVerifiedFactHighlights(
      bestOffer
    );

  const confidence =
    getRecommendationConfidence(
      partialCriteria,
      missingCriteria,
      excludedFamilies
    );

  let message =
    `Per l'uso "${analysis.need?.useCase?.label || "generale"}", questo è il modello che risulta più adatto usando i dati comparabili disponibili.`;

  if (rankingEvidence.length > 0) {
    const evidenceText =
      rankingEvidence
        .map(item =>
          item.score !== null
            ? item.label + ": " + item.score +
              (item.unit ? " " + item.unit : "") +
              (item.protocol ? " (" + item.protocol + ")" : "")
            : item.label
        )
        .join(", ");

    message +=
      " Il ranking ha usato dati comparabili verificati: " + evidenceText + ".";
  }

  if (verifiedFacts.length > 0) {
    const factsText =
      verifiedFacts
        .map(item => item.label + ": " + item.value)
        .join(", ");

    message +=
      " Dati verificati sul prodotto, non usati come punteggio: " + factsText + ".";
  }

  if (
    partialCriteria.length > 0 &&
    excludedFamilies > 0
  ) {
    message +=
      ` Per ${partialCriteria.join(", ")}, ho classificato solo i modelli con dati verificati comparabili; ${excludedFamilies} ${excludedFamilies === 1 ? "famiglia compatibile non è stata classificata" : "famiglie compatibili non sono state classificate"} per mancanza di dati sufficienti.`;
  }

  if (
    missingCriteria.length > 0
  ) {
    message +=
      ` Non ho ancora dati comparabili sufficienti per: ${missingCriteria.join(", ")}.`;
  }

  return {
    reason:
      "needs_based_recommendation",

    useCase:
      analysis.need?.useCase ||
      null,

    familyId:
      winner.familyId,

    title:
      winner.title,

    selectedVariant:
      bestOffer.productId,

    usedCriteria,

    missingCriteria,

    partialCriteria,

    excludedFamilies,

    confidence,

    rankingEvidence,

    verifiedFacts,

    rankingScore:
      winner.ranking
        ?.score ??
      null,

    store:
      bestOffer.store,

    price:
      bestOffer.offer_price,

    currency:
      bestOffer.currency ||
      "EUR",

    ...offerCost,

    message:
      message +
      " " +
      buildCostComparisonMessage(
        offerCost,
        winner.offers
          ?.length ||
        1
      ),
  };
}


// ========================================
// HOME
// ========================================

app.get(
  "/",
  (req, res) => {
    res.send(
      "Servidor DaniSua funcionando"
    );
  }
);


// ========================================
// BETA EVENTI CLIENT
// ========================================

app.post(
  "/events",
  (
    req,
    res
  ) => {
    const eventType =
      safeMetricText(
        req.body
          ?.type,
        40
      );

    const allowedEvents =
      new Set([
        "offer_click",
        "report_error",
      ]);

    if (
      !allowedEvents.has(
        eventType
      )
    ) {
      return res
        .status(
          400
        )
        .json({
          ok: false,
          error:
            "Evento non valido.",
          requestId:
            req.requestId ||
            null,
        });
    }

    const rawPosition =
      req.body
        ?.position;

    const position =
      typeof rawPosition ===
        "number"
        ? rawPosition
        : Number.NaN;

    logInfo(
      "client_event",
      {
        requestId:
          req.requestId ||
          null,
        eventType,
        offerId:
          safeMetricText(
            req.body
              ?.offerId,
            120
          ),
        productId:
          safeMetricText(
            req.body
              ?.productId,
            120
          ),
        familyId:
          safeMetricText(
            req.body
              ?.familyId,
            120
          ),
        store:
          safeMetricText(
            req.body
              ?.store,
            80
          ),
        searchRequestId:
          safeMetricText(
            req.body
              ?.searchRequestId,
            80
          ),
        reportReason:
          eventType ===
            "report_error"
            ? safeMetricText(
                req.body
                  ?.reason,
                80
              )
            : null,
        position:
          Number.isInteger(
            position
          ) &&
          position >= 0 &&
          position <= 100
            ? position
            : null,
      }
    );

    return res
      .status(
        202
      )
      .json({
        ok: true,
        requestId:
          req.requestId ||
          null,
      });
  }
);


// ========================================
// IMMAGINE PRODOTTO
//
// Risolve una foto da una pagina sorgente
// già presente nel catalogo. Non accetta
// URL arbitrari dall'utente.
// ========================================

app.get(
  "/product-image/:productId",
  async (
    req,
    res
  ) => {
    const productId =
      String(
        req.params
          ?.productId ||
        ""
      )
        .trim();

    if (!productId) {
      return res
        .status(404)
        .end();
    }

    const runtime =
      await sourceRegistry
        .getRuntimeOffersSnapshot({
          limitPerSource:
            2000,
          totalLimit:
            5000,
          betaOnly:
            true,
        });

    const imageUrl =
      await fetchProductImageUrl({
        products:
          productsCatalog,
        offers:
          runtime.offers,
        productId,
      });

    if (!imageUrl) {
      return res
        .status(404)
        .end();
    }

    res.set(
      "Cache-Control",
      "public, max-age=21600"
    );

    return res.redirect(
      302,
      imageUrl
    );
  }
);


// ========================================
// HEALTH
// ========================================

app.get(
  "/health",
  async (
    req,
    res
  ) => {
    let runtimeSnapshot = {
      offers: [],
      diagnostics: {
        sourcesFailed: [],
      },
    };

    let reliability = {
      available: false,
      total: 0,
      fresh: 0,
      review: 0,
      stale: 0,
      unknown: 0,
      invalid: 0,
      future: 0,
      requiresRefresh: 0,
      sourceFailures: 0,
    };

    try {
      runtimeSnapshot =
        await sourceRegistry
          .getRuntimeOffersSnapshot({
            limitPerSource:
              2000,
            totalLimit:
              5000,
            betaOnly:
              true,
          });

      const summary =
        sourceRegistry
          .summarizeReliabilityStates(
            runtimeSnapshot
              .offers
          );

      reliability = {
        available: true,
        ...summary,
        freshRatio:
          summary.total > 0
            ? Number(
                (
                  summary.fresh /
                  summary.total
                )
                  .toFixed(
                    4
                  )
              )
            : null,
        requiresRefresh:
          summary.total -
          summary.fresh,
        sourceFailures:
          Array.isArray(
            runtimeSnapshot
              .diagnostics
              ?.sourcesFailed
          )
            ? runtimeSnapshot
                .diagnostics
                .sourcesFailed
                .length
            : 0,
        generatedAt:
          new Date()
            .toISOString(),
      };
    } catch (error) {
      logError(
        "health_runtime_snapshot_error",
        error,
        {
          requestId:
            req.requestId ||
            null,
        }
      );
    }

    const beta =
      buildBetaHealthSnapshot(
        buildBetaReadiness({
          offers:
            runtimeSnapshot
              .offers,
          products:
            productsCatalog,
          targets:
            smartphoneCatalogTargets,
          env:
            process.env,
        })
      );

    res.json({
      ok: true,
      requestId:
        req.requestId ||
        null,
      sources:
        sourceRegistry
          .getSourcesStatus(),
      integrations: {
        awin:
          getAwinHealthStatus(),
      },
      reliability: {
        catalog:
          reliability,
      },
      beta,
      storage:
        getRuntimeStorageStatus({
          env:
            process.env,
        }),
      runtime: {
        node:
          process.version,
        environment:
          process.env.NODE_ENV ||
          "development",
        offerSnapshotCount:
          runtimeSnapshot
            .offers
            .length,
        uptimeSeconds:
          Math.floor(
            process.uptime()
          ),
      },
      time:
        new Date()
          .toISOString(),
    });
  }
);


// ========================================
// SEARCH
// ========================================

app.get(
  "/search",

  async (
    req,
    res,
    next
  ) => {
    try {
      const betaConfig =
        getBetaConfig(
          process.env
        );

      if (
        betaConfig
          .modeEnabled &&
        betaConfig
          .killSwitchEnabled
      ) {
        return res
          .status(
            503
          )
          .json({
            status:
              "beta_paused",
            canRecommend:
              false,
            count:
              0,
            bestOffer:
              null,
            recommendation:
              null,
            results: [],
            message:
              "DaniSua è temporaneamente in pausa mentre verifichiamo le offerte.",
          });
      }

      const rawQuery =
        (
          req.query.q ||
          ""
        )
          .toString()
          .trim();

      const intent =
        detectIntent(
          rawQuery
        );

      const budget =
        extractBudget(
          rawQuery
        );

      const category =
        detectCategory(
          rawQuery
        );

      const objectives =
        detectQualityObjectives(
          rawQuery
        );

      const priceObjective =
        hasPriceObjective(
          rawQuery
        );

      const hardRequirements =
        detectHardRequirements(
          rawQuery
        );

      const productQuery =
        buildCatalogQuery(
          rawQuery,
          intent,
          category
        );

      const sourceSearch =
        await sourceRegistry.searchAll(
          productQuery,
          {
            limitPerSource: 100,
            totalLimit: 300,
            betaOnly: true,
          }
        );

      const runtimeResults =
        sourceSearch.results;

      const rawResults =
        betaConfig
          .modeEnabled
          ? runtimeResults
              .filter(
                offer =>
                  offer
                    ?.eligibility
                    ?.recommendationEligible ===
                  true
              )
          : runtimeResults;

      const results =
        filterOffersByHardRequirements(
          rawResults,
          hardRequirements
        );

      const sourceDiagnostics =
        sourceSearch.diagnostics;

      logInfo(
        "search_source_diagnostics",
        {
          requestId:
            req.requestId ||
            null,
          totalRaw:
            sourceDiagnostics
              ?.totalRaw ??
            0,
          totalAfterTrust:
            sourceDiagnostics
              ?.totalAfterTrust ??
            0,
          returned:
            sourceDiagnostics
              ?.returned ??
            0,
          reliability:
            sourceDiagnostics
              ?.reliability ||
            null,
        }
      );

      if (
        hasVagueStoragePreference(
          rawQuery
        )
      ) {
        const storages =
          [
            ...new Set(
              results
                .map(
                  offer =>
                    offer.storage
                )
                .filter(Boolean)
            ),
          ];

        if (storages.length > 1) {
          return res.json({
            query:
              rawQuery,
            productQuery,
            intent,
            context: {
              budget,
              category,
              objectives,
              priceObjective,
              hardRequirements,
            },
            status:
              "needs_clarification",
            canRecommend: false,
            clarification: {
              needed: true,
              message:
                "Hai chiesto molto spazio. Dimmi la capacità minima che vuoi, così non scelgo io al posto tuo.",
              missing: [
                "storage"
              ],
              options: {
                storages,
              },
            },
            count:
              results.length,
            bestOffer: null,
            recommendation: null,
            ranking: null,
            results,
          });
        }
      }

      if (
        hasDirectComparisonRequest(
          rawQuery
        )
      ) {
        return res.json({
          query:
            rawQuery,
          productQuery,
          intent,
          context: {
            budget,
            category,
            objectives,
            priceObjective,
            hardRequirements,
          },
          status:
            "needs_clarification",
          canRecommend: false,
          clarification: {
            needed: true,
            message:
              "Ho capito che vuoi confrontare due modelli. La comparazione diretta tra due famiglie è il prossimo passo del motore; per ora indicami quale criterio conta di più oppure cerca un modello alla volta.",
            missing: [
              "comparison"
            ],
            options: {},
          },
          count:
            results.length,
          bestOffer: null,
          recommendation: null,
          ranking: null,
          results,
        });
      }


      // ==================================
      // PRODUCT SEARCH
      // ==================================

      if (
        intent ===
        "PRODUCT_SEARCH"
      ) {
        const analysis =
          analyzeProductSearch(
            productQuery,
            results
          );

        const comparableResults =
          Array.isArray(
            analysis
              .selectedProducts
          ) &&
          analysis
            .selectedProducts
            .length > 0
            ? analysis
                .selectedProducts
            : results;

        let bestOffer =
          null;

        let recommendation =
          null;

        if (
          analysis.canRecommend
        ) {
          bestOffer =
            pickBestOffer(
              comparableResults
            );

          recommendation =
            (
              analysis.scope ===
                "product_line" ||
              analysis.scope ===
                "family"
            )
              ? buildGenericPriceRecommendation(
                  bestOffer,
                  comparableResults,
                  analysis.scope
                )
              : buildEquivalentRecommendation(
                  bestOffer,
                  comparableResults
                );
        }

        const variantCoverage =
          shouldReportVariantCoverage(
            comparableResults
          )
            ? buildVariantCoverageMeta(
                productQuery,
                comparableResults
              )
            : null;

        recommendation =
          attachVariantCoverage(
            recommendation,
            variantCoverage
          );

        const offerOutcome =
          finalizeOfferOutcome({
            status:
              analysis.status,
            canRecommend:
              analysis
                .canRecommend,
            message:
              analysis.message,
            bestOffer,
            resultCount:
              comparableResults
                .length,
          });

        if (
          !offerOutcome
            .canRecommend
        ) {
          recommendation =
            null;
        }


        return res.json({
          query:
            rawQuery,

          productQuery,

          intent,

          context: {
            budget,
            category,
            objectives,
            priceObjective,
            hardRequirements,
          },

          status:
            offerOutcome.status,

          canRecommend:
            offerOutcome
              .canRecommend,

          clarification: {
            needed:
              offerOutcome.status ===
                "needs_clarification",

            message:
              offerOutcome.message,

            missing:
              analysis.missing ||
              [],

            options:
              analysis.options ||
              {},
          },

          count:
            comparableResults.length,

          bestOffer,

          recommendation,

          variantCoverage,

          ranking: null,

          results:
            comparableResults,
        });
      }


      // ==================================
      // BEST OFFER
      // ==================================

      if (
        intent ===
        "BEST_OFFER"
      ) {
        const analysis =
          analyzeBestOffer(
            productQuery,
            results
          );

        const comparableResults =
          Array.isArray(
            analysis
              .selectedProducts
          ) &&
          analysis
            .selectedProducts
            .length > 0
            ? analysis
                .selectedProducts
            : results;

        let bestOffer =
          null;

        let recommendation =
          null;

        if (
          analysis.canRecommend
        ) {
          bestOffer =
            pickBestOffer(
              comparableResults
            );

          recommendation =
            buildBestOfferRecommendation(
              bestOffer,
              comparableResults
            );
        }

        const variantCoverage =
          shouldReportVariantCoverage(
            comparableResults
          )
            ? buildVariantCoverageMeta(
                productQuery,
                comparableResults
              )
            : null;

        recommendation =
          attachVariantCoverage(
            recommendation,
            variantCoverage
          );

        const offerOutcome =
          finalizeOfferOutcome({
            status:
              analysis.status,
            canRecommend:
              analysis
                .canRecommend,
            message:
              analysis.message,
            bestOffer,
            resultCount:
              comparableResults
                .length,
          });

        if (
          !offerOutcome
            .canRecommend
        ) {
          recommendation =
            null;
        }


        return res.json({
          query:
            rawQuery,

          productQuery,

          intent,

          context: {
            budget,
            category,
            objectives,
            priceObjective,
            hardRequirements,
          },

          status:
            offerOutcome.status,

          canRecommend:
            offerOutcome
              .canRecommend,

          clarification: {
            needed:
              offerOutcome.status ===
                "needs_clarification",

            message:
              offerOutcome.message,

            missing:
              analysis.missing ||
              [],

            options:
              analysis.options ||
              {},
          },

          count:
            comparableResults.length,

          bestOffer,

          recommendation,

          variantCoverage,

          ranking: null,

          results:
            comparableResults,
        });
      }


      // ==================================
      // BEST PRODUCT
      // ==================================

      if (
        intent ===
        "BEST_PRODUCT"
      ) {
        const analysis =
          analyzeBestProduct(
            results,
            {
              budget,
              objectives,
              priceObjective,
            }
          );

        const bestOffer =
          analysis.bestOffer ||
          null;

        const recommendation =
          analysis.canRecommend
            ? buildBestProductRecommendation(
                analysis.winner,
                bestOffer,
                analysis.ranking
              )
            : null;

        return res.json({
          query:
            rawQuery,

          productQuery,

          intent,

          context: {
            budget,
            category,
            objectives,
            priceObjective,
            hardRequirements,
          },

          status:
            analysis.status,

          canRecommend:
            analysis.canRecommend,

          clarification: {
            needed: false,

            message:
              analysis.message,

            missing: [],

            options: {},
          },

          count:
            analysis
              .selectedOffers
              .length,

          bestOffer,

          recommendation,

          ranking:
            analysis.ranking,

          results:
            analysis.selectedOffers,
        });
      }


      // ==================================
      // RECOMMENDATION
      // ==================================

      if (
        intent ===
        "RECOMMENDATION"
      ) {
        const analysis =
          analyzeRecommendation(
            rawQuery,
            results,
            {
              budget,
              category,
              explicitObjectives:
                objectives,
            }
          );

        const recommendation =
          analysis.canRecommend
            ? buildNeedRecommendation(
                analysis
              )
            : null;

        const needsClarification =
          [
            "needs_category",
            "needs_value_dimension",
          ].includes(
            analysis.status
          );

        return res.json({
          query:
            rawQuery,

          productQuery,

          intent,

          context: {
            budget,
            category,
            objectives,
            priceObjective,
            hardRequirements,

            recommendationNeed:
              analysis.need ||
              null,

            dataCoverage:
              analysis.dataCoverage ||
              null,
          },

          status:
            analysis.status,

          canRecommend:
            analysis.canRecommend,

          clarification: {
            needed:
              needsClarification,

            message:
              analysis.message,

            missing:
              analysis.status ===
                "needs_category"
                ? [
                    "category"
                  ]
                : (
                    analysis.status ===
                      "needs_value_dimension"
                      ? [
                          "value_dimension"
                        ]
                      : []
                  ),

            options:
              analysis.status ===
                "needs_value_dimension"
                ? {
                    criteria: [
                      "camera",
                      "battery",
                      "performance",
                    ],
                  }
                : {},
          },

          count:
            Array.isArray(
              analysis.selectedOffers
            )
              ? analysis
                  .selectedOffers
                  .length
              : 0,

          bestOffer:
            analysis.bestOffer ||
            null,

          recommendation,

          ranking:
            analysis.ranking ||
            null,

          results:
            analysis
              .selectedOffers ||
            [],
        });
      }


      // ==================================
      // FALLBACK
      // ==================================

      return res.json({
        query:
          rawQuery,

        productQuery,

        intent,

        context: {
          budget,
          category,
          objectives,
          priceObjective,
        },

        status:
          "unsupported_intent",

        canRecommend: false,

        clarification: {
          needed: false,

          message:
            "Non sono riuscito a interpretare correttamente la richiesta.",

          missing: [],

          options: {},
        },

        count: 0,

        bestOffer: null,

        recommendation: null,

        ranking: null,

        results: [],
      });

    } catch (error) {
      return next(
        error
      );
    }
  }
);


// ========================================
// 404
// ========================================

app.use(
  (
    req,
    res
  ) => {
    res
      .status(404)
      .json({
        error:
          "Risorsa non trovata.",
        requestId:
          req.requestId ||
          null,
      });
  }
);


// ========================================
// ERROR HANDLER
// ========================================

app.use(
  (
    error,
    req,
    res,
    next
  ) => {
    if (
      res.headersSent
    ) {
      return next(
        error
      );
    }

    const status =
      Number.isInteger(
        error?.status
      ) &&
      error.status >= 400 &&
      error.status <= 599
        ? error.status
        : 500;

    logError(
      "http_error",
      error,
      {
        requestId:
          req.requestId ||
          null,
        method:
          req.method,
        path:
          req.path,
        status,
      }
    );

    const message =
      status === 403
        ? "Richiesta non autorizzata."
        : "Errore interno del server.";

    return res
      .status(status)
      .json({
        error:
          message,
        requestId:
          req.requestId ||
          null,
      });
  }
);


// ========================================
// START
// ========================================

let runtimeStorageStartup =
  null;

try {
  runtimeStorageStartup =
    prepareRuntimeStorage({
      env:
        process.env,
    });

  logInfo(
    "runtime_storage_ready",
    {
      bootstrap:
        runtimeStorageStartup
          ?.bootstrap ||
        null,
      backup:
        runtimeStorageStartup
          ?.backup
          ? {
              backupPath:
                runtimeStorageStartup
                  .backup
                  .backupPath,
              sizeBytes:
                runtimeStorageStartup
                  .backup
                  .sizeBytes,
            }
          : null,
      status:
        runtimeStorageStartup
          ?.status ||
        null,
    }
  );
} catch (error) {
  logError(
    "runtime_storage_error",
    error
  );
}

app.listen(
  PORT,
  HOST,

  () => {
    logInfo(
      "server_started",
      {
        host:
          HOST,
        port:
          PORT,
        environment:
          process.env.NODE_ENV ||
          "development",
        node:
          process.version,
      }
    );

    awinRuntimeScheduler =
      startAwinRuntimeScheduler({
        env:
          process.env,
      });

    setTimeout(
      async () => {
        try {
          const runtime =
            await sourceRegistry
              .getRuntimeOffersSnapshot({
                limitPerSource:
                  2000,
                totalLimit:
                  5000,
                betaOnly:
                  true,
              });

          const reliability =
            sourceRegistry
              .summarizeReliabilityStates(
                runtime.offers
              );

          const betaReadiness =
            buildBetaReadiness({
              offers:
                runtime.offers,
              products:
                productsCatalog,
              targets:
                smartphoneCatalogTargets,
              env:
                process.env,
            });

          logInfo(
            "startup_beta_health",
            {
              reliability,
              beta:
                buildBetaHealthSnapshot(
                  betaReadiness
                ),
              storage:
                getRuntimeStorageStatus({
                  env:
                    process.env,
                }),
              sourceMode:
                sourceRegistry
                  .getRuntimeSourceMode(),
              runtimeOfferCount:
                runtime
                  .offers
                  .length,
            }
          );
        } catch (error) {
          logError(
            "startup_beta_health_error",
            error
          );
        }
      },
      250
    );
  }
);

