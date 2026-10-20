const asyncHandler = require("express-async-handler");
const jwt = require("jsonwebtoken");
const { body, validationResult } = require("express-validator");
const he = require("he");
const Discount = require("../models/discount");

const validation = [
  body("name", "name must be specified").trim().isLength({ min: 1 }).escape(),
  body("value", "value must be a number").isNumeric(),
  body("quantity", "quantity must be a number").isNumeric(),
  body("active", "active must be a boolean").optional().isBoolean(),
];

// Acepta booleanos reales o los strings "true"/"false" que puede enviar el frontend.
// Si el valor no es reconocible devuelve undefined para no pisar el default del schema.
const parseBoolean = (value) => {
  if (typeof value === "boolean") {
    return value;
  }

  if (value === "true") {
    return true;
  }

  if (value === "false") {
    return false;
  }

  return undefined;
};

exports.schema = asyncHandler(async (req, res, next) => {
  const schema = Discount.schema.paths;
  const schemaDetails = Object.keys(schema)
    .map((key) => {
      const field = {
        key: key,
        type: schema[key].instance,
        required: schema[key].isRequired ? true : false,
      };
      if (schema[key].enumValues && schema[key].enumValues.length > 0) {
        field.enum = schema[key].enumValues;
      }
      return field;
    });

  res.json(schemaDetails);
});

exports.list = asyncHandler(async (req, res, next) => {
  const discounts = await Discount.find().sort({ name: 1 }).exec();
  res.json(discounts);
});

exports.create = [
  ...validation,

  async (req, res, next) => {
    const errors = validationResult(req);

    if (!errors.isEmpty()) {
      res.status(422).json({ error: "Validation failed", details: errors.array() });
      return;
    }

    try {
      jwt.verify(req.token, "secretkey");

      const discount = new Discount({
        name: he.decode(req.body.name),
        value: req.body.value,
        quantity: req.body.quantity,
        productId: req.body.productId || undefined,
        type: req.body.type,
        imgUrl: req.body.imgUrl || undefined,
        active: parseBoolean(req.body.active) ?? true,
      });

      await discount.save();
      res.status(200).json({ discount });
    } catch (err) {
      console.log(err);
      res.status(500).json({ error: "Internal Server Error" });
    }
  },
];

exports.update = [
  ...validation,

  async (req, res, next) => {
    const errors = validationResult(req);

    if (!errors.isEmpty()) {
      res.status(422).json({ error: "Validation failed", details: errors.array() });
      return;
    }

    try {
      jwt.verify(req.token, "secretkey");

      const updatedDiscount = {
        name: he.decode(req.body.name),
        value: req.body.value,
        quantity: req.body.quantity,
        productId: req.body.productId || undefined,
        type: req.body.type,
        imgUrl: req.body.imgUrl || undefined,
      };

      // Solo se actualiza active si viene en el body; si no, se conserva el valor actual.
      const active = parseBoolean(req.body.active);
      if (active !== undefined) {
        updatedDiscount.active = active;
      }

      await Discount.findByIdAndUpdate(req.params.id, updatedDiscount, { runValidators: true });
      res.status(200).json({});
    } catch (error) {
      console.log("Error occurred:", error);
      res.status(500).json({ error: "Internal Server Error" });
    }
  },
];

exports.delete = [
  async (req, res, next) => {
    try {
      jwt.verify(req.token, "secretkey");
      await Discount.findByIdAndDelete(req.params.id);
      res.status(200).json({ message: "discount deleted" });
    } catch (error) {
      console.log(`error : ${error}`);
      next(error);
    }
  },
];
