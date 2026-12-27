const asyncHandler = require("express-async-handler");
const StoreStatus = require("../models/storeStatus");
const { computeStoreStatus } = require("../utils/storeSchedule");

const STATUS_ID = "store-status";
const VALID_MODES = ["auto", "open", "closed"];

function sendStatus(res, override) {
  res.set("Cache-Control", "no-store");
  res.json(computeStoreStatus(override));
}

// GET /status: público, lo consume la página web.
exports.get = asyncHandler(async (req, res) => {
  const doc = await StoreStatus.findById(STATUS_ID).lean().exec();
  sendStatus(res, doc);
});

// PUT /status: protegido por token, lo usa el bot/control por Telegram.
exports.update = asyncHandler(async (req, res) => {
  const body = req.body || {};
  const mode = body.mode;
  const source =
    typeof body.source === "string" && body.source.trim()
      ? body.source.trim().slice(0, 100)
      : "telegram";

  if (!VALID_MODES.includes(mode)) {
    return res.status(422).json({
      error: "mode inválido (usar auto, open o closed)",
    });
  }

  let expiresAt = null;
  if (mode !== "auto") {
    if (
      typeof body.expiresAt !== "number" ||
      !Number.isFinite(body.expiresAt)
    ) {
      return res.status(422).json({
        error: "expiresAt (epoch ms) es requerido para open/closed",
      });
    }
    expiresAt = body.expiresAt;
  }

  const now = Date.now();
  // Si ya venció, se guarda directo como automático.
  const normalizedMode =
    mode !== "auto" && expiresAt !== null && expiresAt <= now ? "auto" : mode;

  const updated = await StoreStatus.findByIdAndUpdate(
    STATUS_ID,
    {
      $set: {
        mode: normalizedMode,
        expiresAt: normalizedMode === "auto" ? null : expiresAt,
        updatedAt: now,
        source,
      },
    },
    {
      new: true,
      upsert: true,
      setDefaultsOnInsert: true,
    }
  )
    .lean()
    .exec();

  sendStatus(res, updated);
});
