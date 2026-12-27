const mongoose = require("mongoose");

// Estado único del local (documento singleton _id = "store-status").
// Guarda solo el override manual; el abierto/cerrado efectivo se calcula
// siempre contra el horario y los feriados para que no quede un valor viejo.
const StoreStatusSchema = new mongoose.Schema(
  {
    _id: { type: String, default: "store-status" },
    mode: { type: String, enum: ["auto", "open", "closed"], default: "auto" },
    // epoch ms UTC; null cuando mode es "auto"
    expiresAt: { type: Number, default: null },
    // epoch ms UTC del último cambio/orden recibida
    updatedAt: { type: Number, default: null },
    source: { type: String, default: "auto" },
  },
  { versionKey: false }
);

module.exports = mongoose.model("StoreStatus", StoreStatusSchema);
