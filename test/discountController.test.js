const { test, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const jwt = require("jsonwebtoken");
const Discount = require("../models/discount");
const controller = require("../controllers/discountController");

const originalSave = Discount.prototype.save;
const originalFindByIdAndUpdate = Discount.findByIdAndUpdate;
const token = jwt.sign({ user: "test" }, "secretkey");

afterEach(() => {
  Discount.prototype.save = originalSave;
  Discount.findByIdAndUpdate = originalFindByIdAndUpdate;
});

function makeRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

const createHandler = controller.create[controller.create.length - 1];
const updateHandler = controller.update[controller.update.length - 1];

const validBody = {
  name: "Promo",
  value: 10,
  quantity: 1,
  type: "drink",
  active: "false",
};

test("create interpreta active booleano o string y defaultea true", async () => {
  Discount.prototype.save = async function () {
    return this;
  };

  for (const [active, expected] of [
    [undefined, true],
    [true, true],
    [false, false],
    ["true", true],
    ["false", false],
  ]) {
    const body = { ...validBody };
    if (active === undefined) delete body.active;
    else body.active = active;

    const res = makeRes();
    await createHandler({ body, token }, res, () => {});
    assert.equal(res.statusCode, 200);
    assert.equal(res.body.discount.active, expected);
  }
});

test("update solo cambia active si viene en el body", async () => {
  let captured = null;
  Discount.findByIdAndUpdate = async (id, data, options) => {
    captured = { id, data, options };
    return data;
  };

  const resFalse = makeRes();
  await updateHandler(
    { params: { id: "abc" }, body: { ...validBody, active: "false" }, token },
    resFalse,
    () => {}
  );
  assert.equal(resFalse.statusCode, 200);
  assert.equal(captured.data.active, false);
  assert.equal(captured.options.runValidators, true);

  const resOmitted = makeRes();
  const bodyWithoutActive = { ...validBody };
  delete bodyWithoutActive.active;
  await updateHandler(
    { params: { id: "abc" }, body: bodyWithoutActive, token },
    resOmitted,
    () => {}
  );
  assert.equal(resOmitted.statusCode, 200);
  assert.equal("active" in captured.data, false);
});
