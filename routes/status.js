const express = require("express");
const router = express.Router();
const controller = require("../controllers/statusController");
const { requireStatusToken } = require("../middleware/requireStatusToken");

// Estado público del local: horario normal + override manual (Telegram).
router.get("/", controller.get);
router.put("/", requireStatusToken, controller.update);

module.exports = router;
