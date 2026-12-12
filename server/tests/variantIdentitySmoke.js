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
