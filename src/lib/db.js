"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.runQuery = runQuery;
var better_sqlite3_1 = require("better-sqlite3");
var path_1 = require("path");
// Use a local database file in the project root
var dbPath = path_1.default.resolve(process.cwd(), "ryujin_erp.sqlite");
var db = new better_sqlite3_1.default(dbPath, {
// verbose: console.log 
});
// Seed data if the database is newly created
var initDB = function () {
    // Inventory Table
    db.exec("\n        CREATE TABLE IF NOT EXISTS inventory (\n            id TEXT PRIMARY KEY,\n            name TEXT NOT NULL,\n            quantity INTEGER NOT NULL,\n            location TEXT NOT NULL,\n            status TEXT NOT NULL,\n            supplier TEXT NOT NULL\n        )\n    ");
    // Maintenance Logs Table
    db.exec("\n        CREATE TABLE IF NOT EXISTS maintenance_logs (\n            id INTEGER PRIMARY KEY AUTOINCREMENT,\n            equipment_id TEXT NOT NULL,\n            issue_description TEXT NOT NULL,\n            reported_date TEXT NOT NULL,\n            status TEXT NOT NULL\n        )\n    ");
    // Personal Assets Table (Phase 6.3 - Aegis)
    db.exec("\n        CREATE TABLE IF NOT EXISTS personal_assets (\n            id INTEGER PRIMARY KEY AUTOINCREMENT,\n            object_name TEXT NOT NULL,\n            location_description TEXT NOT NULL,\n            captured_at DATETIME DEFAULT CURRENT_TIMESTAMP\n        )\n    ");
    // Check if we need to seed
    var checkStmt = db.prepare("SELECT count(*) as count FROM inventory");
    var result = checkStmt.get();
    if (result.count === 0) {
        console.log("Seeding SQLite ERP Sandbox with initial data...");
        var insertInventory_1 = db.prepare("\n            INSERT INTO inventory (id, name, quantity, location, status, supplier)\n            VALUES (?, ?, ?, ?, ?, ?)\n        ");
        var seedData = [
            ["MTRL-1029", "Industrial Servo Motor 5kW", 42, "Warehouse Node A-3", "In Stock", "Siemens Global"],
            ["CHIP-884A", "Microcontroller Unit V2", 0, "Warehouse Node B-1", "Out of Stock", "Texas Instruments"],
            ["PIPE-12MM", "Seamless Steel Piping (12mm)", 1500, "Yard C-West", "In Stock", "Thyssenkrupp"],
            ["SENS-404X", "Vibration Sensor Array", 12, "Locker 4", "Low Stock", "Bosch Rexroth"]
        ];
        var insertMany = db.transaction(function (items) {
            for (var _i = 0, items_1 = items; _i < items_1.length; _i++) {
                var item = items_1[_i];
                insertInventory_1.run(item);
            }
        });
        insertMany(seedData);
    }
};
initDB();
function runQuery(sql, params) {
    if (params === void 0) { params = []; }
    try {
        // Handle both SELECT and write operations with parameters
        var isSelect = sql.trim().toUpperCase().startsWith("SELECT");
        if (isSelect) {
            var stmt = db.prepare(sql);
            return {
                success: true,
                data: stmt.all.apply(stmt, params)
            };
        }
        else {
            var stmt = db.prepare(sql);
            var info = stmt.run.apply(stmt, params);
            return {
                success: true,
                changes: info.changes,
                lastInsertRowid: info.lastInsertRowid
            };
        }
    }
    catch (error) {
        return {
            success: false,
            error: error.message
        };
    }
}
