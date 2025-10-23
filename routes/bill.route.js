const express = require("express");
const {
  createBill,
  getAllBills,
  getBillStats,
  getBillById,
  updatePayment,
  deleteBill,
} = require("../controller/bill.controller");
const router = express.Router();

router.post("/", createBill);
router.get("/", getAllBills);
router.get("/stats", getBillStats);
router.get("/:id", getBillById);
router.patch("/:id/payment", updatePayment);
router.delete("/:id", deleteBill);
module.exports = router;
