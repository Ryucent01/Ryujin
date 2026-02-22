"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __generator = (this && this.__generator) || function (thisArg, body) {
    var _ = { label: 0, sent: function() { if (t[0] & 1) throw t[1]; return t[1]; }, trys: [], ops: [] }, f, y, t, g = Object.create((typeof Iterator === "function" ? Iterator : Object).prototype);
    return g.next = verb(0), g["throw"] = verb(1), g["return"] = verb(2), typeof Symbol === "function" && (g[Symbol.iterator] = function() { return this; }), g;
    function verb(n) { return function (v) { return step([n, v]); }; }
    function step(op) {
        if (f) throw new TypeError("Generator is already executing.");
        while (g && (g = 0, op[0] && (_ = 0)), _) try {
            if (f = 1, y && (t = op[0] & 2 ? y["return"] : op[0] ? y["throw"] || ((t = y["return"]) && t.call(y), 0) : y.next) && !(t = t.call(y, op[1])).done) return t;
            if (y = 0, t) op = [op[0] & 2, t.value];
            switch (op[0]) {
                case 0: case 1: t = op; break;
                case 4: _.label++; return { value: op[1], done: false };
                case 5: _.label++; y = op[1]; op = [0]; continue;
                case 7: op = _.ops.pop(); _.trys.pop(); continue;
                default:
                    if (!(t = _.trys, t = t.length > 0 && t[t.length - 1]) && (op[0] === 6 || op[0] === 2)) { _ = 0; continue; }
                    if (op[0] === 3 && (!t || (op[1] > t[0] && op[1] < t[3]))) { _.label = op[1]; break; }
                    if (op[0] === 6 && _.label < t[1]) { _.label = t[1]; t = op; break; }
                    if (t && _.label < t[2]) { _.label = t[2]; _.ops.push(op); break; }
                    if (t[2]) _.ops.pop();
                    _.trys.pop(); continue;
            }
            op = body.call(thisArg, _);
        } catch (e) { op = [6, e]; y = 0; } finally { f = t = 0; }
        if (op[0] & 5) throw op[1]; return { value: op[0] ? op[1] : void 0, done: true };
    }
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.generateCSVReport = generateCSVReport;
exports.generatePDFReport = generatePDFReport;
var fs_1 = require("fs");
var path_1 = require("path");
var pdfkit_1 = require("pdfkit");
var sync_1 = require("csv-stringify/sync");
/**
 * Generates a CSV file from ERP data.
 * @param data Array of objects representing rows
 * @param fileName Name of the file to save
 * @returns Absolute path to the generated file
 */
function generateCSVReport(data, fileName) {
    return __awaiter(this, void 0, void 0, function () {
        var csvContent, filePath;
        return __generator(this, function (_a) {
            csvContent = (0, sync_1.stringify)(data, { header: true });
            filePath = path_1.default.resolve(process.cwd(), "reports", "".concat(fileName, ".csv"));
            // Ensure directory exists
            if (!fs_1.default.existsSync(path_1.default.dirname(filePath))) {
                fs_1.default.mkdirSync(path_1.default.dirname(filePath), { recursive: true });
            }
            fs_1.default.writeFileSync(filePath, csvContent);
            return [2 /*return*/, filePath];
        });
    });
}
/**
 * Generates a PDF file from ERP data.
 * @param title Report Title
 * @param data Array of objects representing rows
 * @param fileName Name of the file to save
 * @returns Absolute path to the generated file
 */
function generatePDFReport(title, data, fileName) {
    return __awaiter(this, void 0, void 0, function () {
        return __generator(this, function (_a) {
            return [2 /*return*/, new Promise(function (resolve, reject) {
                    try {
                        var doc_1 = new pdfkit_1.default();
                        var filePath_1 = path_1.default.resolve(process.cwd(), "reports", "".concat(fileName, ".pdf"));
                        if (!fs_1.default.existsSync(path_1.default.dirname(filePath_1))) {
                            fs_1.default.mkdirSync(path_1.default.dirname(filePath_1), { recursive: true });
                        }
                        var stream = fs_1.default.createWriteStream(filePath_1);
                        doc_1.pipe(stream);
                        // Title
                        doc_1.fontSize(25).text(title, { align: "center" });
                        doc_1.moveDown();
                        doc_1.fontSize(10).text("Generated on: ".concat(new Date().toLocaleString()), { align: "center" });
                        doc_1.moveDown(2);
                        // Table-like structure
                        if (data.length > 0) {
                            var keys_1 = Object.keys(data[0]);
                            // Headers
                            doc_1.fontSize(12).font("Helvetica-Bold");
                            var y_1 = doc_1.y;
                            var x_1 = 50;
                            keys_1.forEach(function (key) {
                                doc_1.text(key.toUpperCase(), x_1, y_1, { width: 100 });
                                x_1 += 100;
                            });
                            doc_1.moveDown();
                            doc_1.font("Helvetica");
                            // Rows
                            data.forEach(function (row) {
                                x_1 = 50;
                                y_1 = doc_1.y;
                                keys_1.forEach(function (key) {
                                    doc_1.text(String(row[key] || "N/A"), x_1, y_1, { width: 100 });
                                    x_1 += 100;
                                });
                                doc_1.moveDown(0.5);
                                // Basic page wrap check
                                if (doc_1.y > 700) {
                                    doc_1.addPage();
                                }
                            });
                        }
                        else {
                            doc_1.text("No data items found.");
                        }
                        doc_1.end();
                        stream.on("finish", function () { return resolve(filePath_1); });
                    }
                    catch (e) {
                        reject(e);
                    }
                })];
        });
    });
}
