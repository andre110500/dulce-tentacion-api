const { test } = require("node:test");
const assert = require("node:assert/strict");
const Product = require("../models/product");

test("Product valida campos requeridos", async () => {
  await assert.rejects(
    () => new Product({ name: "Helado" }).validate(),
    (error) => error.name === "ValidationError"
  );
});

test("Product acepta subType permitido para su type", async () => {
  const product = new Product({
    name: "Coca",
    price: 2500,
    type: "drink",
    subType: "soft-drink",
  });
  await product.validate();
});

test("Product rechaza subType no permitido para su type", async () => {
  const product = new Product({
    name: "Coca",
    price: 2500,
    type: "drink",
    subType: "tub",
  });
  await assert.rejects(
    () => product.validate(),
    (error) => error.errors?.subType?.message === "subType is not valid for this product type"
  );
});
