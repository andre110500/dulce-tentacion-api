require("dotenv").config();

const mongoose = require("mongoose");
const Discount = require("../models/discount");

const mongoDB = process.env.MONGODB_URI || process.env.DEV_DB_URL;

// Agrega la propiedad active (booleano) a los discounts que ya estan en la base,
// usando true como valor para los que todavia no la tienen.
async function migrateDiscountActive() {
  if (!mongoDB) {
    throw new Error("Missing MONGODB_URI or DEV_DB_URL");
  }

  await mongoose.connect(mongoDB, { serverSelectionTimeoutMS: 5000 });

  const result = await Discount.updateMany(
    { active: { $exists: false } },
    { $set: { active: true } },
    { runValidators: true }
  );

  console.log(
    `Discounts migrated: ${result.modifiedCount} updated, ${result.matchedCount} without active found.`
  );
}

migrateDiscountActive()
  .catch((error) => {
    console.error(`Could not migrate discounts: ${error.message}`);
    process.exitCode = 1;
  })
  .finally(async () => {
    await mongoose.disconnect();
  });
