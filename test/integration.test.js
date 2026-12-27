const { before, after, test } = require("node:test");
const assert = require("node:assert/strict");
const request = require("supertest");
const mongoose = require("mongoose");
const { MongoMemoryServer } = require("mongodb-memory-server");

let app;
let mongod;
let token;
let statusToken = "test-status-token";

before(async () => {
  // Base MongoDB descartable en memoria, solo para tests. No usa .env ni la DB real.
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri("dulce-tentacion-test");
  process.env.NODE_ENV = "test";
  process.env.STORE_STATUS_TOKEN = statusToken;
  process.env.CLIENTSCORS_ALLOWED_ORIGINS = "http://localhost:3000";

  app = require("../app");
  await mongoose.connection.asPromise();
});

after(async () => {
  await mongoose.disconnect();
  if (mongod) await mongod.stop();
});

test("GET /status devuelve estado público y PUT requiere token", async () => {
  const initial = await request(app).get("/status").expect(200);
  assert.equal(initial.headers["cache-control"], "no-store");
  assert.equal(initial.body.timezone, "America/Argentina/Buenos_Aires");
  assert.equal(initial.body.mode, "auto");

  await request(app).put("/status").send({ mode: "auto" }).expect(401);
  await request(app)
    .put("/status")
    .set("x-status-token", "incorrecto")
    .send({ mode: "auto" })
    .expect(401);
});

test("PUT /status valida, persiste overrides y GET los refleja", async () => {
  const expiresAt = Date.now() + 60 * 60 * 1000;

  await request(app)
    .put("/status")
    .set("Authorization", `Bearer ${statusToken}`)
    .send({ mode: "invalido" })
    .expect(422);

  await request(app)
    .put("/status")
    .set("Authorization", `Bearer ${statusToken}`)
    .send({ mode: "open" })
    .expect(422);

  const updated = await request(app)
    .put("/status")
    .set("Authorization", `Bearer ${statusToken}`)
    .send({ mode: "open", expiresAt, source: "telegram" })
    .expect(200);

  assert.equal(updated.body.isOpen, true);
  assert.equal(updated.body.mode, "open");
  assert.equal(updated.body.expiresAt, expiresAt);
  assert.equal(updated.body.source, "telegram");

  const fetched = await request(app).get("/status").expect(200);
  assert.equal(fetched.body.isOpen, true);
  assert.equal(fetched.body.mode, "open");

  // Un override vencido se guarda normalizado como auto.
  const expired = await request(app)
    .put("/status")
    .set("Authorization", `Bearer ${statusToken}`)
    .send({ mode: "closed", expiresAt: Date.now() - 1000 })
    .expect(200);
  assert.equal(expired.body.mode, "auto");
  assert.equal(expired.body.expiresAt, null);
});

test("users: signup, duplicado, validación, signin y token", async () => {
  const signup = await request(app)
    .post("/users/signup")
    .send({ username: "tester", password: "secreto123" })
    .expect(200);
  assert.equal(signup.body.user.username, "tester");
  assert.notEqual(signup.body.user.password, "secreto123");

  await request(app)
    .post("/users/signup")
    .send({ username: "tester", password: "otro" })
    .expect(409);

  await request(app)
    .post("/users/signup")
    .send({ username: "", password: "x" })
    .expect(422);

  await request(app)
    .post("/users/signin")
    .send({ username: "tester", password: "incorrecto" })
    .expect(401);

  await request(app)
    .post("/users/signin")
    .send({ username: "noexiste", password: "x" })
    .expect(404);

  const signin = await request(app)
    .post("/users/signin")
    .send({ username: "tester", password: "secreto123" })
    .expect(200);
  assert.equal(typeof signin.body.token, "string");
  token = signin.body.token;

  const auth = await request(app)
    .post("/users/auth")
    .set("Authorization", `Bearer ${token}`)
    .send({})
    .expect(200);
  assert.equal(auth.body.message, "auth passed");

  await request(app)
    .post("/users/auth")
    .set("Authorization", "Bearer token-invalido")
    .send({})
    .expect(403);
});

test("discounts: CRUD completo con auth y manejo de active", async () => {
  const created = await request(app)
    .post("/discounts")
    .set("Authorization", `Bearer ${token}`)
    .send({
      name: "Promo <b>verano</b>",
      value: 10,
      quantity: 2,
      type: "drink",
      imgUrl: "https://example.com/promo.png",
      active: "false",
    })
    .expect(200);
  assert.equal(created.body.discount.active, false);
  assert.equal(created.body.discount.name, "Promo <b>verano</b>");
  const id = created.body.discount._id;

  await request(app)
    .post("/discounts")
    .set("Authorization", `Bearer ${token}`)
    .send({ name: "", value: "no-numero", quantity: 1 })
    .expect(422);

  const list = await request(app).get("/discounts").expect(200);
  assert.equal(list.body.length, 1);
  assert.equal(list.body[0]._id, id);

  const schema = await request(app).get("/discounts/schema").expect(200);
  const activeField = schema.body.find((field) => field.key === "active");
  assert.equal(activeField.required, false);

  await request(app)
    .put(`/discounts/${id}`)
    .set("Authorization", `Bearer ${token}`)
    .send({
      name: "Promo actualizada",
      value: 15,
      quantity: 3,
      type: "drink",
      active: "true",
    })
    .expect(200);

  const afterUpdate = await request(app).get("/discounts").expect(200);
  assert.equal(afterUpdate.body[0].name, "Promo actualizada");
  assert.equal(afterUpdate.body[0].active, true);

  await request(app)
    .put(`/discounts/${id}`)
    .set("Authorization", `Bearer ${token}`)
    .send({ name: "Promo sin active", value: 20, quantity: 4, type: "drink" })
    .expect(200);

  const afterOmit = await request(app).get("/discounts").expect(200);
  assert.equal(afterOmit.body[0].active, true);

  await request(app)
    .delete(`/discounts/${id}`)
    .set("Authorization", `Bearer ${token}`)
    .expect(200);

  const empty = await request(app).get("/discounts").expect(200);
  assert.equal(empty.body.length, 0);
});

test("products: schema, CRUD, filtro por type y validación de subType", async () => {
  const schema = await request(app).get("/products/schema").expect(200);
  assert.ok(Array.isArray(schema.body.fields));
  assert.ok(schema.body.subTypesByType["frozen-treat"].includes("tub"));

  const created = await request(app)
    .post("/products")
    .set("Authorization", `Bearer ${token}`)
    .send({
      name: "  Helado <b>pistacho</b>  ",
      price: 2500,
      type: "frozen-treat",
      subType: "tub",
      description: "Rico",
      outOfStock: false,
    })
    .expect(200);
  assert.equal(created.body.product.name, "Helado <b>pistacho</b>");
  assert.equal(created.body.product.price, 2500);
  const id = created.body.product._id;

  const invalidSubType = await request(app)
    .post("/products")
    .set("Authorization", `Bearer ${token}`)
    .send({ name: "Invalido", price: 100, type: "drink", subType: "tub" })
    .expect(422);
  assert.equal(invalidSubType.body.error, "Schema validation failed");
  assert.equal(invalidSubType.body.errors[0].field, "subType");

  const missingName = await request(app)
    .post("/products")
    .set("Authorization", `Bearer ${token}`)
    .send({ price: 100, type: "drink" })
    .expect(422);
  assert.equal(missingName.body.errors[0].field, "name");

  const drink = await request(app)
    .post("/products")
    .set("Authorization", `Bearer ${token}`)
    .send({ name: "Agua", price: 500, type: "drink", subType: "soft-drink" })
    .expect(200);

  const filtered = await request(app)
    .get("/products?type=drink")
    .expect(200);
  assert.equal(filtered.body.length, 1);
  assert.equal(filtered.body[0].name, "Agua");

  const all = await request(app).get("/products").expect(200);
  assert.deepEqual(
    all.body.map((product) => product.name),
    ["Helado <b>pistacho</b>", "Agua"]
  );

  await request(app)
    .put(`/products/${id}`)
    .set("Authorization", `Bearer ${token}`)
    .send({
      name: "Helado actualizado",
      price: 3000,
      type: "frozen-treat",
      subType: "popsicle",
    })
    .expect(200);

  const afterUpdate = await request(app).get("/products").expect(200);
  const updated = afterUpdate.body.find((product) => product._id === id);
  assert.equal(updated.name, "Helado actualizado");
  assert.equal(updated.subType, "popsicle");

  await request(app)
    .put(`/products/${id}`)
    .set("Authorization", `Bearer ${token}`)
    .send({ name: "Malo", price: 3000, type: "frozen-treat", subType: "can" })
    .expect(422);

  await request(app)
    .delete(`/products/${id}`)
    .set("Authorization", `Bearer ${token}`)
    .expect(200);
  await request(app)
    .delete(`/products/${drink.body.product._id}`)
    .set("Authorization", `Bearer ${token}`)
    .expect(200);

  const empty = await request(app).get("/products").expect(200);
  assert.equal(empty.body.length, 0);
});

test("carousel: CRUD, búsqueda por id/slug y validaciones", async () => {
  const created = await request(app)
    .post("/carousel")
    .set("Authorization", `Bearer ${token}`)
    .send({
      name: "menu-casa",
      slides: [{ type: "menu", order: 0, duration: 5, active: true }],
    })
    .expect(200);
  const id = created.body.carousel._id;
  assert.equal(created.body.carousel.slides.length, 1);

  await request(app)
    .post("/carousel")
    .set("Authorization", `Bearer ${token}`)
    .send({ name: "" })
    .expect(422);

  const byId = await request(app).get(`/carousel/${id}`).expect(200);
  assert.equal(byId.body.name, "menu-casa");

  const bySlug = await request(app)
    .get("/carousel/slug/menu-casa")
    .expect(200);
  assert.equal(bySlug.body._id, id);

  await request(app).get("/carousel/slug/no-existe").expect(404);
  await request(app).get(`/carousel/${new mongoose.Types.ObjectId()}`).expect(404);

  await request(app)
    .put(`/carousel/${id}`)
    .set("Authorization", `Bearer ${token}`)
    .send({
      name: "menu-noche",
      slides: [{ type: "imagen", imageUrl: "https://example.com/a.jpg", order: 1 }],
    })
    .expect(200);

  const afterUpdate = await request(app).get(`/carousel/${id}`).expect(200);
  assert.equal(afterUpdate.body.name, "menu-noche");
  assert.equal(afterUpdate.body.slides[0].type, "imagen");

  const list = await request(app).get("/carousel").expect(200);
  assert.equal(list.body.length, 1);

  const schema = await request(app).get("/carousel/schema").expect(200);
  assert.ok(schema.body.some((field) => field.key === "name"));

  await request(app)
    .delete(`/carousel/${id}`)
    .set("Authorization", `Bearer ${token}`)
    .expect(200);
  await request(app).get(`/carousel/${id}`).expect(404);
});

test("generic: CRUD por type, schema y type inválido", async () => {
  await request(app).get("/generic/invalido").expect(400);

  const schema = await request(app)
    .get("/generic/flavour/schema")
    .expect(200);
  assert.deepEqual(
    schema.body.map((field) => field.key).sort(),
    ["__v", "_id", "imgUrl", "name", "outOfStock"]
  );

  const created = await request(app)
    .post("/generic/flavour")
    .set("Authorization", `Bearer ${token}`)
    .send({ name: "Chocolate", outOfStock: false })
    .expect(200);
  const id = created.body.item._id;
  assert.equal(created.body.item.name, "Chocolate");

  await request(app)
    .post("/generic/flavour")
    .set("Authorization", `Bearer ${token}`)
    .send({ name: "" })
    .expect(422);

  const list = await request(app).get("/generic/flavour").expect(200);
  assert.equal(list.body.length, 1);
  assert.equal(list.body[0]._id, id);

  await request(app)
    .put(`/generic/flavour/${id}`)
    .set("Authorization", `Bearer ${token}`)
    .send({ name: "Vainilla", outOfStock: true, imgUrl: "https://example.com/v.png" })
    .expect(200);

  const afterUpdate = await request(app).get("/generic/flavour").expect(200);
  assert.equal(afterUpdate.body[0].name, "Vainilla");
  assert.equal(afterUpdate.body[0].outOfStock, true);

  await request(app)
    .delete(`/generic/flavour/${id}`)
    .set("Authorization", `Bearer ${token}`)
    .expect(200);

  const empty = await request(app).get("/generic/flavour").expect(200);
  assert.equal(empty.body.length, 0);
});

test("ruta inexistente devuelve 404", async () => {
  await request(app).get("/ruta-que-no-existe").expect(404);
});
