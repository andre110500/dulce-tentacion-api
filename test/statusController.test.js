const { test, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const StoreStatus = require("../models/storeStatus");
const controller = require("../controllers/statusController");
const { computeStoreStatus } = require("../utils/storeSchedule");

const originalFindById = StoreStatus.findById;
const originalFindByIdAndUpdate = StoreStatus.findByIdAndUpdate;

afterEach(() => {
  StoreStatus.findById = originalFindById;
  StoreStatus.findByIdAndUpdate = originalFindByIdAndUpdate;
});

function makeRes() {
  const res = {
    statusCode: 200,
    body: null,
    headers: {},
    set(name, value) {
      this.headers[name] = value;
      return this;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

test("GET /status devuelve estado público con Cache-Control no-store", async () => {
  const stored = {
    mode: "auto",
    expiresAt: null,
    updatedAt: 123,
    source: "telegram",
  };
  StoreStatus.findById = () => ({
    lean: () => ({ exec: async () => stored }),
  });

  const res = makeRes();
  await controller.get({}, res, () => {});

  assert.equal(res.statusCode, 200);
  assert.equal(res.headers["Cache-Control"], "no-store");
  assert.deepEqual(res.body, computeStoreStatus(stored));
});

test("PUT /status rechaza mode inválido y falta de expiresAt", async () => {
  const resInvalid = makeRes();
  await controller.update({ body: { mode: "invalido" } }, resInvalid, () => {});
  assert.equal(resInvalid.statusCode, 422);
  assert.match(resInvalid.body.error, /mode inválido/);

  const resMissingExpiry = makeRes();
  await controller.update({ body: { mode: "open" } }, resMissingExpiry, () => {});
  assert.equal(resMissingExpiry.statusCode, 422);
  assert.match(resMissingExpiry.body.error, /expiresAt/);
});

test("PUT /status guarda override vigente y normaliza vencidos a auto", async () => {
  let savedUpdate = null;
  StoreStatus.findByIdAndUpdate = (id, update) => {
    savedUpdate = { id, update };
    return {
      lean: () => ({
        exec: async () => update.$set,
      }),
    };
  };

  const future = Date.now() + 60 * 60 * 1000;
  const res = makeRes();
  await controller.update(
    { body: { mode: "open", expiresAt: future, source: "  telegram  " } },
    res,
    () => {}
  );

  assert.equal(res.statusCode, 200);
  assert.equal(savedUpdate.id, "store-status");
  assert.equal(savedUpdate.update.$set.mode, "open");
  assert.equal(savedUpdate.update.$set.expiresAt, future);
  assert.equal(savedUpdate.update.$set.source, "telegram");
  assert.equal(res.body.isOpen, true);
  assert.equal(res.body.mode, "open");

  const past = Date.now() - 1000;
  const resExpired = makeRes();
  await controller.update(
    { body: { mode: "closed", expiresAt: past } },
    resExpired,
    () => {}
  );
  assert.equal(resExpired.statusCode, 200);
  assert.equal(savedUpdate.update.$set.mode, "auto");
  assert.equal(savedUpdate.update.$set.expiresAt, null);

  const resAuto = makeRes();
  await controller.update({ body: { mode: "auto" } }, resAuto, () => {});
  assert.equal(resAuto.statusCode, 200);
  assert.equal(savedUpdate.update.$set.mode, "auto");
  assert.equal(savedUpdate.update.$set.expiresAt, null);
});
