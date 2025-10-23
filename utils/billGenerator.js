const PDFDocument = require("pdfkit");
const fs = require("fs");
const path = require("path");
const cloudinary = require("../config/cloudinary");

class BillGenerator {
  static async generatePDF(bill) {
    return new Promise((resolve, reject) => {
      try {
        // Create local folder
        const billsDir = path.join(__dirname, "../public/bills");
        if (!fs.existsSync(billsDir))
          fs.mkdirSync(billsDir, { recursive: true });

        const fileName = `bill-${bill.billNumber}.pdf`;
        const filePath = path.join(billsDir, fileName);

        const doc = new PDFDocument({ margin: 50 });
        const writeStream = fs.createWriteStream(filePath);
        doc.pipe(writeStream);

        // ========= HEADER =========
        doc.fontSize(24).text("INVOICE", { align: "center" });
        doc.moveDown(0.5);
        doc.fontSize(10);
        doc.text("Nodecrat", { align: "center" });
        doc.text("123 Business Street, City, State - 123456", {
          align: "center",
        });
        doc.text("Phone: +91 1234567890 | Email: Nodecrat.com", {
          align: "center",
        });
        doc.text("GSTIN: 22AAAAA0000A1Z5", { align: "center" });
        doc.moveDown();
        doc.moveTo(50, doc.y).lineTo(550, doc.y).stroke();
        doc.moveDown();

        // ========= BILL DETAILS =========
        const startY = doc.y;
        doc.fontSize(10);
        doc.text(`Bill No: ${bill.billNumber}`, 50, startY);
        doc.text(
          `Date: ${new Date(bill.createdAt).toLocaleDateString()}`,
          50,
          startY + 15
        );
        doc.text(
          `Time: ${new Date(bill.createdAt).toLocaleTimeString()}`,
          50,
          startY + 30
        );
        doc.text(
          `Payment: ${bill.paymentMethod.toUpperCase()}`,
          50,
          startY + 45
        );

        doc.text("Bill To:", 350, startY);
        doc.text(bill.customer.name, 350, startY + 15);
        doc.text(`Mobile: ${bill.customer.mobile}`, 350, startY + 30);
        if (bill.customer.email)
          doc.text(`Email: ${bill.customer.email}`, 350, startY + 45);

        doc.moveDown(4);
        doc.moveTo(50, doc.y).lineTo(550, doc.y).stroke();
        doc.moveDown();

        // ========= TABLE HEADERS =========
        const tableTop = doc.y;
        doc.fontSize(10).font("Helvetica-Bold");
        doc.text("Item", 50, tableTop);
        doc.text("Qty", 280, tableTop, { width: 50, align: "center" });
        doc.text("Price", 340, tableTop, { width: 80, align: "right" });
        doc.text("Amount", 430, tableTop, { width: 100, align: "right" });
        doc
          .moveTo(50, tableTop + 15)
          .lineTo(550, tableTop + 15)
          .stroke();
        doc.font("Helvetica");

        // ========= ITEM ROWS =========
        let currentY = tableTop + 25;
        bill.products.forEach((item) => {
          if (currentY > 700) {
            doc.addPage();
            currentY = 50;
          }
          doc.text(item.productName, 50, currentY, { width: 220 });
          doc.text(item.quantity.toString(), 280, currentY, {
            width: 50,
            align: "center",
          });
          doc.text(`₹${item.price.toFixed(2)}`, 340, currentY, {
            width: 80,
            align: "right",
          });
          doc.text(`₹${item.subtotal.toFixed(2)}`, 430, currentY, {
            width: 100,
            align: "right",
          });
          currentY += 25;
        });

        doc.moveTo(50, currentY).lineTo(550, currentY).stroke();
        currentY += 15;

        // ========= SUMMARY =========
        doc.fontSize(10);
        doc.text("Subtotal:", 350, currentY);
        doc.text(`₹${bill.subtotal.toFixed(2)}`, 430, currentY, {
          width: 100,
          align: "right",
        });
        currentY += 20;

        if (bill.discount > 0) {
          doc.text(`Discount (${bill.discountType}):`, 350, currentY);
          doc.text(`-₹${bill.discount.toFixed(2)}`, 430, currentY, {
            width: 100,
            align: "right",
          });
          currentY += 20;
        }

        if (bill.tax > 0) {
          doc.text(`Tax (${bill.taxRate}%):`, 350, currentY);
          doc.text(`₹${bill.tax.toFixed(2)}`, 430, currentY, {
            width: 100,
            align: "right",
          });
          currentY += 20;
        }

        doc.moveTo(350, currentY).lineTo(550, currentY).stroke();
        currentY += 10;

        doc.fontSize(12).font("Helvetica-Bold");
        doc.text("Total Amount:", 350, currentY);
        doc.text(`₹${bill.totalAmount.toFixed(2)}`, 430, currentY, {
          width: 100,
          align: "right",
        });
        currentY += 25;

        doc.fontSize(10).font("Helvetica");
        doc.text(`Amount Paid: ₹${bill.amountPaid.toFixed(2)}`, 350, currentY, {
          width: 180,
          align: "right",
        });
        currentY += 15;

        if (bill.amountDue > 0) {
          doc.fillColor("red");
          doc.text(`Amount Due: ₹${bill.amountDue.toFixed(2)}`, 350, currentY, {
            width: 180,
            align: "right",
          });
          doc.fillColor("black");
        }

        doc.moveDown(3);
        doc.fontSize(9);
        doc.text("Thank you for your business!", { align: "center" });
        doc.text("Terms & Conditions Apply", { align: "center" });

        if (bill.notes) {
          doc.moveDown();
          doc.text(`Notes: ${bill.notes}`, { align: "left" });
        }

        doc.end();

        // ========= STREAM EVENTS =========
        writeStream.on("error", (err) => reject(err));

        writeStream.on("finish", async () => {
          try {
            // Upload to Cloudinary as RAW type PDF
            const uploadRes = await cloudinary.uploader.upload(filePath, {
              folder: "bills",
              resource_type: "raw",
              public_id: fileName.replace(".pdf", ""),
              overwrite: true,
            });

            if (fs.existsSync(filePath)) fs.unlinkSync(filePath);

            console.log("PDF uploaded to Cloudinary at:", uploadRes.secure_url);
            resolve(uploadRes.secure_url);
          } catch (uploadErr) {
            console.error("Cloudinary upload failed:", uploadErr);
            resolve(null);
          }
        });
      } catch (err) {
        reject(err);
      }
    });
  }
}

module.exports = BillGenerator;