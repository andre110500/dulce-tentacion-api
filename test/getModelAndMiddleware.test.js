const { test } = require("node:test");
const assert = require("node:assert/strict");
const getModel = require("../utils/getModel");
const validateModelType = require("../middleware/validateModelType");

test("getModel devuelve los modelos válidos", () => {
  for (const type of ["flavour", "sauce", "crock", "cream", "osito", "alfamio"]) {
    const Model = getModel(type);
    assert.equal(typeof Model, "function");
  }
});

test("getModel lanza error con un tipo inválido", () => {
  assert.throws(() => getModel("invalido"), /Invalid model type: invalido/);
});

test("validateModelType adjunta el modelo al request", () => {
  const req = { params: { type: "flavour" } };
  let nextCalled = false;
  validateModelType(req, {}, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, true);
  assert.equal(req.model, getModel("flavour"));
});

test("validateModelType responde 400 con tipo inválido", () => {
  const req = { params: { type: "invalido" } };
  let statusCode = null;
  let body = null;
  const res = {
    status(code) {
      statusCode = code;
      return this;
    },
    json(payload) {
      body = payload;
      return this;
    },
  };
  let nextCalled = false;
  validateModelType(req, res, () => {
    nextCalled = true;
  });
  assert.equal(nextCalled, false);
  assert.equal(statusCode, 400);
  assert.match(body.error, /Invalid model type/);
});
