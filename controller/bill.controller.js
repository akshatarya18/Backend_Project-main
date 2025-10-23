const billModel = require("../models/bill.model");
const customerModel = require("../models/customer.model");
const productModel = require("../models/product.model");
const BillGenerator = require("../utils/billGenerator"); // Import the generator

// Generate unique bill number
const generateBillNumber = async () => {
  const date = new Date();
  const year = date.getFullYear().toString().slice(-2);
  const month = String(date.getMonth() + 1).padStart(2, "0");

  const lastBill = await billModel.findOne().sort({ createdAt: -1 });
  let sequence = 1;

  if (lastBill && lastBill.billNumber.startsWith(`BL${year}${month}`)) {
    const lastSequence = parseInt(lastBill.billNumber.slice(-4));
    sequence = lastSequence + 1;
  }

  return `BL${year}${month}${String(sequence).padStart(4, "0")}`;
};

const createBill = async (req, res) => {
  try {
    const {
      customerId,
      products,
      discount = 0,
      discountType = "fixed",
      taxRate = 0,
      paymentMethod = "cash",
      amountPaid,
      notes,
    } = req.body;

    // Validation
    if (!customerId) {
      return res.status(400).json({
        success: false,
        message: "Customer ID is required",
      });
    }

    if (!products || !Array.isArray(products) || products.length === 0) {
      return res.status(400).json({
        success: false,
        message: "At least one product is required",
      });
    }

    // Validate discount
    if (discount < 0) {
      return res.status(400).json({
        success: false,
        message: "Discount cannot be negative",
      });
    }

    if (discountType === "percentage" && discount > 100) {
      return res.status(400).json({
        success: false,
        message: "Percentage discount cannot exceed 100%",
      });
    }

    // Validate tax rate
    if (taxRate < 0 || taxRate > 100) {
      return res.status(400).json({
        success: false,
        message: "Tax rate must be between 0 and 100",
      });
    }

    // Find existing customer
    const existingCustomer = await customerModel.findById(customerId);

    if (!existingCustomer) {
      return res.status(404).json({
        success: false,
        message: "Customer not found. Please create customer first.",
      });
    }

    // Process products and calculate amounts
    let subtotal = 0;
    const billProducts = [];
    const productsToUpdate = [];

    for (const item of products) {
      // Validate product item
      if (!item.product) {
        return res.status(400).json({
          success: false,
          message: "Product ID is required for each item",
        });
      }

      if (!item.quantity || item.quantity <= 0) {
        return res.status(400).json({
          success: false,
          message: "Valid quantity is required for each product",
        });
      }

      const product = await productModel.findById(item.product);

      if (!product) {
        return res.status(404).json({
          success: false,
          message: `Product not found: ${item.product}`,
        });
      }

      if (!product.isActive) {
        return res.status(400).json({
          success: false,
          message: `Product ${product.productName} is not active`,
        });
      }

      if (product.stock < item.quantity) {
        return res.status(400).json({
          success: false,
          message: `Insufficient stock for ${product.productName}. Available: ${product.stock}, Requested: ${item.quantity}`,
        });
      }

      const itemSubtotal = product.price * item.quantity;
      subtotal += itemSubtotal;

      billProducts.push({
        product: product._id,
        productName: product.productName,
        quantity: item.quantity,
        price: product.price,
        subtotal: itemSubtotal,
      });

      // Store product updates to execute after bill creation
      productsToUpdate.push({
        id: product._id,
        quantity: item.quantity,
      });
    }

    // Calculate discount
    let discountAmount = discount;
    if (discountType === "percentage") {
      discountAmount = (subtotal * discount) / 100;
    }

    // Ensure discount doesn't exceed subtotal
    if (discountAmount > subtotal) {
      return res.status(400).json({
        success: false,
        message: "Discount amount cannot exceed subtotal",
      });
    }

    // Calculate tax
    const taxableAmount = subtotal - discountAmount;
    const taxAmount = (taxableAmount * taxRate) / 100;

    // Calculate total
    const totalAmount = taxableAmount + taxAmount;

    // Payment calculations
    const paidAmount = amountPaid !== undefined ? amountPaid : totalAmount;

    // Validate payment amount
    if (paidAmount < 0) {
      return res.status(400).json({
        success: false,
        message: "Payment amount cannot be negative",
      });
    }

    const dueAmount = Math.max(0, totalAmount - paidAmount);

    let paymentStatus = "paid";
    if (dueAmount > 0) {
      paymentStatus = paidAmount > 0 ? "partial" : "pending";
    }

    // Generate bill number
    const billNumber = await generateBillNumber();

    // Create bill
    const newBill = await billModel.create({
      billNumber,
      customer: existingCustomer._id,
      products: billProducts,
      subtotal: Math.round(subtotal * 100) / 100,
      discount: Math.round(discountAmount * 100) / 100,
      discountType,
      tax: Math.round(taxAmount * 100) / 100,
      taxRate,
      totalAmount: Math.round(totalAmount * 100) / 100,
      paymentMethod,
      paymentStatus,
      amountPaid: Math.round(paidAmount * 100) / 100,
      amountDue: Math.round(dueAmount * 100) / 100,
      notes: notes?.trim(),
    });

    // Update product stock after successful bill creation
    for (const item of productsToUpdate) {
      await productModel.findByIdAndUpdate(
        item.id,
        { $inc: { stock: -item.quantity } },
        { new: true }
      );
    }

    // Update customer statistics
    existingCustomer.totalPurchases += 1;
    existingCustomer.totalSpent += totalAmount;
    await existingCustomer.save();

    // Populate and return
    const populatedBill = await billModel
      .findById(newBill._id)
      .populate("customer", "name mobile email")
      .populate("products.product", "productName barcode");

    // Generate PDF asynchronously
    let pdfUrl = null;
    try {
      pdfUrl = await BillGenerator.generatePDF(populatedBill);
      console.log("PDF generated successfully:", pdfUrl);
    } catch (pdfError) {
      console.error("PDF generation failed:", pdfError.message);
      // Don't fail the bill creation if PDF generation fails
    }

    res.status(201).json({
      success: true,
      message: "Bill created successfully",
      bill: populatedBill,
      pdfUrl: pdfUrl, // Include PDF URL in response
    });
  } catch (err) {
    console.error("Create bill error:", err);

    // Handle duplicate key errors
    if (err.code === 11000) {
      return res.status(400).json({
        success: false,
        message: "Duplicate entry detected",
        error: err.message,
      });
    }

    // Handle validation errors
    if (err.name === "ValidationError") {
      return res.status(400).json({
        success: false,
        message: "Validation error",
        error: err.message,
      });
    }

    // Handle cast errors (invalid ObjectId)
    if (err.name === "CastError") {
      return res.status(400).json({
        success: false,
        message: "Invalid ID format",
        error: err.message,
      });
    }

    res.status(500).json({
      success: false,
      message: "Internal Server Error",
      error: err.message,
    });
  }
};

const getAllBills = async (req, res) => {
  try {
    const {
      page = 1,
      limit = 10,
      customer,
      startDate,
      endDate,
      paymentStatus,
      search,
    } = req.query;

    const query = {};

    if (customer) query.customer = customer;

    if (paymentStatus) {
      const validStatuses = ["paid", "pending", "partial"];
      if (validStatuses.includes(paymentStatus)) {
        query.paymentStatus = paymentStatus;
      }
    }

    if (startDate || endDate) {
      query.createdAt = {};
      if (startDate) {
        const start = new Date(startDate);
        start.setHours(0, 0, 0, 0);
        query.createdAt.$gte = start;
      }
      if (endDate) {
        const end = new Date(endDate);
        end.setHours(23, 59, 59, 999);
        query.createdAt.$lte = end;
      }
    }

    if (search) {
      query.billNumber = { $regex: search, $options: "i" };
    }

    const pageNum = Math.max(1, parseInt(page));
    const limitNum = Math.min(100, Math.max(1, parseInt(limit)));
    const skip = (pageNum - 1) * limitNum;

    const bills = await billModel
      .find(query)
      .populate("customer", "name mobile email")
      .populate("products.product", "productName barcode")
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limitNum)
      .lean();

    const total = await billModel.countDocuments(query);

    res.status(200).json({
      success: true,
      message: "Bills fetched successfully",
      data: {
        bills,
        pagination: {
          total,
          page: pageNum,
          limit: limitNum,
          pages: Math.ceil(total / limitNum),
        },
      },
    });
  } catch (err) {
    console.error("Get bills error:", err);
    res.status(500).json({
      success: false,
      message: "Internal Server Error",
      error: err.message,
    });
  }
};

const getBillById = async (req, res) => {
  try {
    const { id } = req.params;

    if (!id) {
      return res.status(400).json({
        success: false,
        message: "Bill ID is required",
      });
    }

    const bill = await billModel
      .findById(id)
      .populate("customer")
      .populate("products.product");

    if (!bill) {
      return res.status(404).json({
        success: false,
        message: "Bill not found",
      });
    }

    res.status(200).json({
      success: true,
      message: "Bill fetched successfully",
      bill,
    });
  } catch (err) {
    console.error("Get bill error:", err);

    if (err.name === "CastError") {
      return res.status(400).json({
        success: false,
        message: "Invalid bill ID format",
      });
    }

    res.status(500).json({
      success: false,
      message: "Internal Server Error",
      error: err.message,
    });
  }
};

// New endpoint to generate/regenerate PDF for existing bill
const generateBillPDF = async (req, res) => {
  try {
    const { id } = req.params;

    if (!id) {
      return res.status(400).json({
        success: false,
        message: "Bill ID is required",
      });
    }

    const bill = await billModel
      .findById(id)
      .populate("customer", "name mobile email")
      .populate("products.product", "productName barcode");

    if (!bill) {
      return res.status(404).json({
        success: false,
        message: "Bill not found",
      });
    }

    const pdfUrl = await BillGenerator.generatePDF(bill);

    res.status(200).json({
      success: true,
      message: "PDF generated successfully",
      pdfUrl: pdfUrl,
    });
  } catch (err) {
    console.error("Generate PDF error:", err);

    if (err.name === "CastError") {
      return res.status(400).json({
        success: false,
        message: "Invalid bill ID format",
      });
    }

    res.status(500).json({
      success: false,
      message: "PDF generation failed",
      error: err.message,
    });
  }
};

const updatePayment = async (req, res) => {
  try {
    const { id } = req.params;
    const { amountPaid, paymentMethod } = req.body;

    if (!id) {
      return res.status(400).json({
        success: false,
        message: "Bill ID is required",
      });
    }

    if (amountPaid === undefined || amountPaid <= 0) {
      return res.status(400).json({
        success: false,
        message: "Valid payment amount is required",
      });
    }

    const bill = await billModel.findById(id);

    if (!bill) {
      return res.status(404).json({
        success: false,
        message: "Bill not found",
      });
    }

    if (bill.paymentStatus === "paid") {
      return res.status(400).json({
        success: false,
        message: "Bill is already fully paid",
      });
    }

    const newTotalPaid = bill.amountPaid + amountPaid;

    if (newTotalPaid > bill.totalAmount) {
      return res.status(400).json({
        success: false,
        message: `Payment amount exceeds due amount. Maximum allowed: ₹${bill.amountDue.toFixed(
          2
        )}`,
      });
    }

    const newAmountDue = bill.totalAmount - newTotalPaid;

    let paymentStatus = "paid";
    if (newAmountDue > 0.01) {
      paymentStatus = newTotalPaid > 0 ? "partial" : "pending";
    }

    bill.amountPaid = Math.round(newTotalPaid * 100) / 100;
    bill.amountDue = Math.round(newAmountDue * 100) / 100;
    bill.paymentStatus = paymentStatus;
    if (paymentMethod) bill.paymentMethod = paymentMethod;

    await bill.save();

    const populatedBill = await billModel
      .findById(bill._id)
      .populate("customer", "name mobile email")
      .populate("products.product", "productName barcode");

    res.status(200).json({
      success: true,
      message: "Payment updated successfully",
      bill: populatedBill,
    });
  } catch (err) {
    console.error("Update payment error:", err);

    if (err.name === "CastError") {
      return res.status(400).json({
        success: false,
        message: "Invalid bill ID format",
      });
    }

    res.status(500).json({
      success: false,
      message: "Internal Server Error",
      error: err.message,
    });
  }
};

const deleteBill = async (req, res) => {
  try {
    const { id } = req.params;

    if (!id) {
      return res.status(400).json({
        success: false,
        message: "Bill ID is required",
      });
    }

    const bill = await billModel.findById(id);

    if (!bill) {
      return res.status(404).json({
        success: false,
        message: "Bill not found",
      });
    }

    // Restore product stock
    for (const item of bill.products) {
      const product = await productModel.findById(item.product);
      if (product) {
        await productModel.findByIdAndUpdate(item.product, {
          $inc: { stock: item.quantity },
        });
      }
    }

    // Update customer statistics
    const customer = await customerModel.findById(bill.customer);
    if (customer) {
      await customerModel.findByIdAndUpdate(bill.customer, {
        $inc: {
          totalPurchases: -1,
          totalSpent: -bill.totalAmount,
        },
      });
    }

    await billModel.findByIdAndDelete(id);

    res.status(200).json({
      success: true,
      message: "Bill deleted successfully",
    });
  } catch (err) {
    console.error("Delete bill error:", err);

    if (err.name === "CastError") {
      return res.status(400).json({
        success: false,
        message: "Invalid bill ID format",
      });
    }

    res.status(500).json({
      success: false,
      message: "Internal Server Error",
      error: err.message,
    });
  }
};

const getBillStats = async (req, res) => {
  try {
    const { startDate, endDate } = req.query;

    const matchStage = {};
    if (startDate || endDate) {
      matchStage.createdAt = {};
      if (startDate) {
        const start = new Date(startDate);
        start.setHours(0, 0, 0, 0);
        matchStage.createdAt.$gte = start;
      }
      if (endDate) {
        const end = new Date(endDate);
        end.setHours(23, 59, 59, 999);
        matchStage.createdAt.$lte = end;
      }
    }

    const stats = await billModel.aggregate([
      { $match: matchStage },
      {
        $group: {
          _id: null,
          totalBills: { $sum: 1 },
          totalRevenue: { $sum: "$totalAmount" },
          totalDiscount: { $sum: "$discount" },
          totalTax: { $sum: "$tax" },
          totalCollected: { $sum: "$amountPaid" },
          totalDue: { $sum: "$amountDue" },
          averageBillAmount: { $avg: "$totalAmount" },
          paidBills: {
            $sum: { $cond: [{ $eq: ["$paymentStatus", "paid"] }, 1, 0] },
          },
          partialBills: {
            $sum: { $cond: [{ $eq: ["$paymentStatus", "partial"] }, 1, 0] },
          },
          pendingBills: {
            $sum: { $cond: [{ $eq: ["$paymentStatus", "pending"] }, 1, 0] },
          },
        },
      },
      {
        $project: {
          _id: 0,
          totalBills: 1,
          totalRevenue: { $round: ["$totalRevenue", 2] },
          totalDiscount: { $round: ["$totalDiscount", 2] },
          totalTax: { $round: ["$totalTax", 2] },
          totalCollected: { $round: ["$totalCollected", 2] },
          totalDue: { $round: ["$totalDue", 2] },
          averageBillAmount: { $round: ["$averageBillAmount", 2] },
          paidBills: 1,
          partialBills: 1,
          pendingBills: 1,
        },
      },
    ]);

    const result = stats[0] || {
      totalBills: 0,
      totalRevenue: 0,
      totalDiscount: 0,
      totalTax: 0,
      totalCollected: 0,
      totalDue: 0,
      averageBillAmount: 0,
      paidBills: 0,
      partialBills: 0,
      pendingBills: 0,
    };

    res.status(200).json({
      success: true,
      message: "Statistics fetched successfully",
      stats: result,
    });
  } catch (err) {
    console.error("Get stats error:", err);
    res.status(500).json({
      success: false,
      message: "Internal Server Error",
      error: err.message,
    });
  }
};

module.exports = {
  createBill,
  getAllBills,
  getBillById,
  generateBillPDF,
  updatePayment,
  deleteBill,
  getBillStats,
};