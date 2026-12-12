const fs = require("fs");
const path = require("path");
const os = require("os");

const {
  openDatabase,
  upsertOffer,
  getOfferById,
  closeDatabase,
} = require("../db/database");

const {
  verifyOffer,
} = require("../db/manualVerification");

const {
  evaluateOfferEligibility,
} = require("../utils/offerEligibility");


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
  const tempDir =
    fs.mkdtempSync(
      path.join(
        os.tmpdir(),
        "danisua-verify-"
      )
    );

  const databasePath =
    path.join(
      tempDir,
      "verify.sqlite"
    );

  let db = null;

  try {
    db =
      openDatabase(
        databasePath
      );

    upsertOffer(
      db,
      {
        id:
          "verify-test",
        source:
          "bootstrap-local",
        store:
          "Unieuro",
        seller:
          "Unieuro",
        productId:
          "apple-iphone-17-256-black",
        familyId:
          "apple-iphone-17",
        title:
          "Apple iPhone 17 256 GB Nero",
        offer_price:
          969,
        currency:
          "EUR",
        old_price:
          null,
        shipping_price:
          null,
        stock:
          true,
        condition:
          null,
        url:
          "https://example.com/old",
        observedAt:
          null,
        pricing: {
          type:
            "standard",
          conditional:
            false,
        },
        trust: {
          trustTier:
            "A",
          betaEligible:
            true,
        },
        productMatch: {
          confidence:
            1,
          reason:
            "bootstrap_exact_product_id",
        },
      }
    );

    const before =
      getOfferById(
        db,
        "verify-test"
      );

    const beforeEligibility =
      evaluateOfferEligibility(
        {
          ...before.payload,
          trust: {
            betaEligible:
              true,
          },
        },
        {
          requireFreshness:
            false,
        }
      );

    assert(
      beforeEligibility
        .conditionKnown ===
        false,
      "Fixture iniziale deve avere condition sconosciuta"
    );

    const result =
      verifyOffer(
        db,
        {
          offerId:
            "verify-test",
          verifier:
            "T0",
          observedAt:
            new Date(
              Date.now() -
              5 * 60 * 1000
            )
              .toISOString(),
          price:
            959,
          shipping:
            0,
          stock:
            true,
          condition:
            "new",
          seller:
            "Unieuro",
          url:
            "https://www.unieuro.it/online/test",
          image:
            "https://example.com/image.jpg",
          gtin:
            "1234567890123",
        }
      );

    assert(
      result.finalCost ===
        959 &&
      result.condition ===
        "new" &&
      typeof result
        .observedAtItaly ===
        "string" &&
      result
        .observedAtItaly
        .length > 0,
      "Verifica assistita deve salvare costo finale, condition e ora italiana"
    );

    const saved =
      getOfferById(
        db,
        "verify-test"
      );

    assert(
      saved.offer_price ===
        959 &&
      saved.shipping_price ===
        0 &&
      saved.stock ===
        true &&
      saved
        .payload
        ?.condition ===
        "new" &&
      saved
        .payload
        ?.verification
        ?.verifiedBy ===
        "T0" &&
      saved
        .payload
        ?.observedAt,
      "SQLite deve conservare tutti i campi della verifica"
    );

    const eligibility =
      evaluateOfferEligibility(
        {
          ...saved.payload,
          trust: {
            betaEligible:
              true,
          },
        }
      );

    assert(
      eligibility
        .bestOfferEligible ===
        true,
      "Offerta appena verificata con campi completi deve essere eleggibile"
    );

    console.log(
      "✅ ASSISTED VERIFICATION — persistent exact offer verification"
    );
  } finally {
    if (db) {
      closeDatabase(
        db
      );
    }

    fs.rmSync(
      tempDir,
      {
        recursive: true,
        force: true,
      }
    );
  }
}


try {
  main();
} catch (error) {
  console.error(
    "❌ ASSISTED VERIFICATION",
    error.message
  );

  process.exitCode = 1;
}
