const asyncHandler = require("express-async-handler");
const jwt = require("jsonwebtoken");
const { body, validationResult } = require("express-validator");
const Carousel = require("../models/carousel");

exports.schema = asyncHandler(async (req, res, next) => {
  const schema = Carousel.schema.paths;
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
  const carousels = await Carousel.find().sort({ name: 1 }).exec();
  res.json(carousels);
});

exports.get = asyncHandler(async (req, res, next) => {
  const carousel = await Carousel.findById(req.params.id).exec();
  if (!carousel) {
    return res.status(404).json({ error: "Carousel not found" });
  }
  res.json(carousel);
});

exports.getBySlug = asyncHandler(async (req, res, next) => {
  const carousel = await Carousel.findOne({ name: req.params.slug }).exec();
  if (!carousel) {
    return res.status(404).json({ error: "Carousel not found" });
  }
  res.json(carousel);
});

exports.create = [
  body("name", "name must be specified").trim().isLength({ min: 1 }).escape(),

  async (req, res, next) => {
    const errors = validationResult(req);

    if (!errors.isEmpty()) {
      res.status(422).json({ error: "Validation failed", details: errors.array() });
      return;
    }

    try {
      jwt.verify(req.token, "secretkey");

      const carousel = new Carousel({
        name: req.body.name,
        slides: req.body.slides || [],
      });

      await carousel.save();
      res.status(200).json({ carousel });
    } catch (err) {
      console.log(err);
      res.status(500).json({ error: "Internal Server Error" });
    }
  },
];

exports.update = [
  body("name", "name must be specified").trim().isLength({ min: 1 }).escape(),

  async (req, res, next) => {
    const errors = validationResult(req);

    if (!errors.isEmpty()) {
      res.status(422).json({ error: "Validation failed", details: errors.array() });
      return;
    }

    try {
      jwt.verify(req.token, "secretkey");

      const updatedCarousel = {
        name: req.body.name,
        slides: req.body.slides || [],
      };

      await Carousel.findByIdAndUpdate(req.params.id, updatedCarousel, { runValidators: true });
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
      await Carousel.findByIdAndDelete(req.params.id);
      res.status(200).json({ message: "carousel deleted" });
    } catch (error) {
      console.log(`error : ${error}`);
      next(error);
    }
  },
];
