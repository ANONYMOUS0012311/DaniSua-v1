const {
  extractCapacityValues,
  evaluateVariantUrlIdentity,
} = require("../utils/variantIdentity");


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
  assert(
    JSON.stringify(
      extractCapacityValues(
        "6gb-256gb-black"
      )
    ) ===
      JSON.stringify(
        [6, 256]
      ),
    "Deve estrarre RAM e storage senza confonderli"
  );

  const redmi = {
    model:
      "REDMI Note 17 Pro 5G",
    storage:
      "256 GB",
    color:
      "Black",
  };

  const redmiExact =
    evaluateVariantUrlIdentity(
      redmi,
      "https://www.euronics.it/xiaomi-smartphone-redmi-note-17-pro-5g-6gb-256gb-black/262009515.html"
    );

  assert(
    redmiExact.status !==
      "mismatch",
    `6 GB RAM + 256 GB storage non deve produrre storage_conflict: ${JSON.stringify(redmiExact)}`
  );

  const wrongStorage =
    evaluateVariantUrlIdentity(
      redmi,
      "https://example.com/redmi-note-17-pro-5g-6gb-512gb-black"
    );

  assert(
    wrongStorage.status ===
      "mismatch" &&
    wrongStorage.reason ===
      "storage_conflict",
    "256 GB deve rifiutare una URL con capacità esplicite incompatibili"
  );

  const s26 = {
    model:
      "Galaxy S26",
    storage:
      "256 GB",
    color:
      "White",
  };

  for (
    const wrongUrl of [
      "https://example.com/samsung-galaxy-s26-ultra-256gb-white",
      "https://example.com/samsung-galaxy-s26-plus-256gb-white",
      "https://example.com/samsung-galaxy-s26+-256gb-white",
      "https://example.com/samsung-galaxy-s26-fe-256gb-white",
    ]
  ) {
    const tierConflict =
      evaluateVariantUrlIdentity(
        s26,
        wrongUrl
      );

    assert(
      tierConflict.status ===
        "mismatch" &&
      tierConflict.reason ===
        "model_tier_conflict",
      `Galaxy S26 base deve rifiutare tier diverso: ${wrongUrl} -> ${JSON.stringify(tierConflict)}`
    );
  }

  const iphone17 = {
    model:
      "iPhone 17",
    storage:
      "256 GB",
    color:
      "Black",
  };

  for (
    const wrongUrl of [
      "https://example.com/apple-iphone-17-pro-256gb-black",
      "https://example.com/apple-iphone-17-pro-max-256gb-black",
      "https://example.com/apple-iphone-17e-256gb-black",
    ]
  ) {
    const tierConflict =
      evaluateVariantUrlIdentity(
        iphone17,
        wrongUrl
      );

    assert(
      tierConflict.status ===
        "mismatch",
      `iPhone 17 base deve rifiutare variante diversa: ${wrongUrl}`
    );
  }

  const generationConflict =
    evaluateVariantUrlIdentity(
      iphone17,
      "https://example.com/apple-iphone-16-256gb-black"
    );

  assert(
    generationConflict.status ===
      "mismatch" &&
    generationConflict.reason ===
      "model_generation_conflict",
    "iPhone 17 deve rifiutare iPhone 16"
  );


  const badMediaWorld =
    evaluateVariantUrlIdentity(
      s26,
      "https://www.mediaworld.it/it/product/_samsung-galaxy-m1-256gb-1024-gb-titanium-jetblack-564048.html"
    );

  assert(
    badMediaWorld.status ===
      "mismatch",
    "La URL MediaWorld M1 / Jetblack deve restare rifiutata"
  );

  console.log(
    "✅ VARIANT IDENTITY — storage tokens"
  );
}


try {
  main();
} catch (error) {
  console.error(
    "❌ VARIANT IDENTITY",
    error.message
  );

  process.exitCode = 1;
}
