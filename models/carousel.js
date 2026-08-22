const mongoose = require("mongoose");

const Schema = mongoose.Schema;

const CarouselSlideSchema = new Schema({
  type: {
    type: String,
    enum: ["menu", "imagen"],
    required: true,
  },
  imageId: { type: String, required: false },
  imageUrl: { type: String, required: false },
  duration: { type: Number, default: 5, required: true },
  order: { type: Number, required: true },
  active: { type: Boolean, default: true },
});

const CarouselSchema = new Schema({
  name: { type: String, required: true },
  slides: [CarouselSlideSchema],
});

module.exports = mongoose.model("Carousel", CarouselSchema);
