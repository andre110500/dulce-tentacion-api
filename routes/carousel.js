var express = require("express");
var router = express.Router();
const controller = require("../controllers/carouselController");
const getBearerHeaderToSetTokenStringOnReq = require("../middleware/getBearerHeaderToSetTokenStringOnReq");

router.get("/", controller.list);

router.get("/schema", controller.schema);

router.get("/slug/:slug", controller.getBySlug);

router.get("/:id", controller.get);

router.post(
  "/",
  getBearerHeaderToSetTokenStringOnReq,
  controller.create
);

router.put(
  "/:id",
  getBearerHeaderToSetTokenStringOnReq,
  controller.update
);

router.delete(
  "/:id",
  getBearerHeaderToSetTokenStringOnReq,
  controller.delete
);

module.exports = router;
