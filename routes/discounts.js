var express = require("express");
var router = express.Router();
const controller = require("../controllers/discountController");
const getBearerHeaderToSetTokenStringOnReq = require("../middleware/getBearerHeaderToSetTokenStringOnReq");

router.get("/", controller.list);

router.get("/schema", controller.schema);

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
