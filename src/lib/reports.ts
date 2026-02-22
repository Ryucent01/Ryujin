import fs from "fs";
import path from "path";
import PDFDocument from "pdfkit";
import { stringify } from "csv-stringify/sync";

/**
 * Generates a CSV file from ERP data.
 * @param data Array of objects representing rows
 * @param fileName Name of the file to save
 * @returns Absolute path to the generated file
 */
export async function generateCSVReport(data: any[], fileName: string): Promise<string> {
    const csvContent = stringify(data, { header: true });
    const filePath = path.resolve(process.cwd(), "reports", `${fileName}.csv`);

    // Ensure directory exists
    if (!fs.existsSync(path.dirname(filePath))) {
        fs.mkdirSync(path.dirname(filePath), { recursive: true });
    }

    fs.writeFileSync(filePath, csvContent);
    return filePath;
}

/**
 * Generates a PDF file from ERP data.
 * @param title Report Title
 * @param data Array of objects representing rows
 * @param fileName Name of the file to save
 * @returns Absolute path to the generated file
 */
export async function generatePDFReport(title: string, data: any[], fileName: string): Promise<string> {
    return new Promise((resolve, reject) => {
        try {
            const doc = new PDFDocument();
            const filePath = path.resolve(process.cwd(), "reports", `${fileName}.pdf`);

            if (!fs.existsSync(path.dirname(filePath))) {
                fs.mkdirSync(path.dirname(filePath), { recursive: true });
            }

            const stream = fs.createWriteStream(filePath);
            doc.pipe(stream);

            // Title
            doc.fontSize(25).text(title, { align: "center" });
            doc.moveDown();
            doc.fontSize(10).text(`Generated on: ${new Date().toLocaleString()}`, { align: "center" });
            doc.moveDown(2);

            // Table-like structure
            if (data.length > 0) {
                const keys = Object.keys(data[0]);

                // Headers
                doc.fontSize(12).font("Helvetica-Bold");
                let y = doc.y;
                let x = 50;
                keys.forEach(key => {
                    doc.text(key.toUpperCase(), x, y, { width: 100 });
                    x += 100;
                });
                doc.moveDown();
                doc.font("Helvetica");

                // Rows
                data.forEach(row => {
                    x = 50;
                    y = doc.y;
                    keys.forEach(key => {
                        doc.text(String(row[key] || "N/A"), x, y, { width: 100 });
                        x += 100;
                    });
                    doc.moveDown(0.5);

                    // Basic page wrap check
                    if (doc.y > 700) {
                        doc.addPage();
                    }
                });
            } else {
                doc.text("No data items found.");
            }

            doc.end();
            stream.on("finish", () => resolve(filePath));
        } catch (e) {
            reject(e);
        }
    });
}
