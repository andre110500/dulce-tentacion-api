const { test, afterEach } = require("node:test");
const assert = require("node:assert/strict");
const { requireStatusToken } = require("../middleware/requireStatusToken");

const originalToken = process.env.STORE_STATUS_TOKEN;

afterEach(() => {
  if (originalToken === undefined) {
    delete process.env.STORE_STATUS_TOKEN;
  } else {
    process.env.STORE_STATUS_TOKEN = originalToken;
  }
});

function run(reqHeaders) {
  const req = { headers: reqHeaders };
  let statusCode = null;
  let body = null;
  let nextCalled = false;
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
  requireStatusToken(req, res, () => {
    nextCalled = true;
  });
  return { statusCode, body, nextCalled };
}

test("responde 503 si STORE_STATUS_TOKEN no está configurado", () => {
  delete process.env.STORE_STATUS_TOKEN;
  const result = run({ authorization: "Bearer loquesea" });
  assert.equal(result.statusCode, 503);
  assert.equal(result.nextCalled, false);
});

test("acepta el token por Authorization Bearer y por x-status-token", () => {
  process.env.STORE_STATUS_TOKEN = "token-secreto";

  assert.equal(run({ authorization: "Bearer token-secreto" }).nextCalled, true);
  assert.equal(run({ "x-status-token": "token-secreto" }).nextCalled, true);
});

test("rechaza token incorrecto, ausente o de distinto largo", () => {
  process.env.STORE_STATUS_TOKEN = "token-secreto";

  for (const headers of [
    {},
    { authorization: "Bearer incorrecto" },
    { authorization: "Bearer token-secret" },
    { "x-status-token": "" },
  ]) {
    const result = run(headers);
    assert.equal(result.statusCode, 401);
    assert.equal(result.nextCalled, false);
  }
});
