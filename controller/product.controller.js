const productModel = require("../models/product.model");

const addProduct = async (req, res) => {
  try {
    const { productName, price, stock,  category, description } =
      req.body;

    if (!productName || price === undefined || stock === undefined) {
      return res.status(400).json({
        success: false,
        message: "Product name, price, and stock are required",
      });
    }

    // if (barcode) {
    //   const existing = await productModel.findOne({ barcode });
    //   if (existing) {
    //     return res.status(400).json({
    //       success: false,
    //       message: "Product with this barcode already exists",
    //     });
    //   }
    // }

    const product = await productModel.create({
      productName,
      price,
      stock,
      category,
      description,
    });

    res.status(201).json({
      success: true,
      message: "Product added successfully",
      product,
    });
  } catch (err) {
    console.error("Add product error:", err);
    res.status(500).json({
      success: false,
      message: "Internal Server Error",
      error: err.message,
    });
  }
};

const getAllProducts = async (req, res) => {
  try {
    const { search, category, page = 1, limit = 10, lowStock } = req.query;

    const query = { isActive: true };

    if (search) {
      query.$or = [
        { productName: { $regex: search, $options: "i" } },
        // { barcode: { $regex: search, $options: "i" } },
      ];
    }

    if (category) {
      query.category = category;
    }

    if (lowStock === "true") {
      query.stock = { $lte: 10 };
    }

    const skip = (parseInt(page) - 1) * parseInt(limit);

    const products = await productModel
      .find(query)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(parseInt(limit));

    const total = await productModel.countDocuments(query);

    res.status(200).json({
      success: true,
      message: "Products fetched successfully",
      data: {
        products,
        pagination: {
          total,
          page: parseInt(page),
          limit: parseInt(limit),
          pages: Math.ceil(total / parseInt(limit)),
        },
      },
    });
  } catch (err) {
    console.error("Get products error:", err);
    res.status(500).json({
      success: false,
      message: "Internal Server Error",
      error: err.message,
    });
  }
};

const getProductById = async (req, res) => {
  try {
    const { id } = req.params;

    const product = await productModel.findById(id);

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    res.status(200).json({
      success: true,
      message: "Product fetched successfully",
      product,
    });
  } catch (err) {
    console.error("Get product error:", err);
    res.status(500).json({
      success: false,
      message: "Internal Server Error",
      error: err.message,
    });
  }
};

const updateProduct = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      productName,
      price,
      stock,
      
      category,
      description,
      isActive,
    } = req.body;

    const product = await productModel.findByIdAndUpdate(
      id,
      { productName, price, stock,  category, description, isActive },
      { new: true, runValidators: true }
    );

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    res.status(200).json({
      success: true,
      message: "Product updated successfully",
      product,
    });
  } catch (err) {
    console.error("Update product error:", err);
    res.status(500).json({
      success: false,
      message: "Internal Server Error",
      error: err.message,
    });
  }
};

const deleteProduct = async (req, res) => {
  try {
    const { id } = req.params;

    const product = await productModel.findByIdAndUpdate(
      id,
      { isActive: false },
      { new: true }
    );

    if (!product) {
      return res.status(404).json({
        success: false,
        message: "Product not found",
      });
    }

    res.status(200).json({
      success: true,
      message: "Product deactivated successfully",
    });
  } catch (err) {
    console.error("Delete product error:", err);
    res.status(500).json({
      success: false,
      message: "Internal Server Error",
      error: err.message,
    });
  }
};

module.exports = {
  addProduct,
  getAllProducts,
  getProductById,
  updateProduct,
  deleteProduct,
};
