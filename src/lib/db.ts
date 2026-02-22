import path from "path";
import fs from "fs";

// Use a local database file in the project root
const dbPath = path.resolve(process.cwd(), "ryujin_erp.sqlite");

let Database: any;
let db: any;

try {
    Database = require("better-sqlite3");
    db = new Database(dbPath, {});
} catch (e) {
    console.warn("⚠️  [Aegis] SQLite Native Bindings Missing (better-sqlite3).");
    console.warn("⚠️  Local database tools (Phase 4) are currently disabled in this packaged mode.");

    // Create a dummy db object that acts as a black hole so the rest of the script doesn't crash
    db = {
        exec: () => { },
        prepare: () => ({ get: () => ({ count: 1 }), run: () => ({ changes: 0 }), all: () => [] }),
        transaction: (fn: any) => fn
    };
}

// Seed data if the database is newly created
const initDB = () => {
    // Inventory Table
    db.exec(`
        CREATE TABLE IF NOT EXISTS inventory (
            id TEXT PRIMARY KEY,
            name TEXT NOT NULL,
            quantity INTEGER NOT NULL,
            location TEXT NOT NULL,
            status TEXT NOT NULL,
            supplier TEXT NOT NULL
        )
    `);

    // Maintenance Logs Table
    db.exec(`
        CREATE TABLE IF NOT EXISTS maintenance_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            equipment_id TEXT NOT NULL,
            issue_description TEXT NOT NULL,
            reported_date TEXT NOT NULL,
            status TEXT NOT NULL
        )
    `);

    // Personal Assets Table (Phase 6.3 - Aegis)
    db.exec(`
        CREATE TABLE IF NOT EXISTS personal_assets (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            object_name TEXT NOT NULL,
            location_description TEXT NOT NULL,
            captured_at DATETIME DEFAULT CURRENT_TIMESTAMP
        )
    `);

    // Check if we need to seed
    const checkStmt = db.prepare("SELECT count(*) as count FROM inventory");
    const result = checkStmt.get() as { count: number };

    if (result.count === 0) {
        console.log("Seeding SQLite ERP Sandbox with initial data...");
        const insertInventory = db.prepare(`
            INSERT INTO inventory (id, name, quantity, location, status, supplier)
            VALUES (?, ?, ?, ?, ?, ?)
        `);

        const seedData = [
            ["MTRL-1029", "Industrial Servo Motor 5kW", 42, "Warehouse Node A-3", "In Stock", "Siemens Global"],
            ["CHIP-884A", "Microcontroller Unit V2", 0, "Warehouse Node B-1", "Out of Stock", "Texas Instruments"],
            ["PIPE-12MM", "Seamless Steel Piping (12mm)", 1500, "Yard C-West", "In Stock", "Thyssenkrupp"],
            ["SENS-404X", "Vibration Sensor Array", 12, "Locker 4", "Low Stock", "Bosch Rexroth"]
        ];

        const insertMany = db.transaction((items) => {
            for (const item of items) {
                insertInventory.run(item);
            }
        });

        insertMany(seedData);
    }
};

initDB();

export function runQuery(sql: string, params: any[] = []) {
    try {
        // Handle both SELECT and write operations with parameters
        const isSelect = sql.trim().toUpperCase().startsWith("SELECT");
        if (isSelect) {
            const stmt = db.prepare(sql);
            return {
                success: true,
                data: stmt.all(...params)
            };
        } else {
            const stmt = db.prepare(sql);
            const info = stmt.run(...params);
            return {
                success: true,
                changes: info.changes,
                lastInsertRowid: info.lastInsertRowid
            };
        }
    } catch (error: any) {
        return {
            success: false,
            error: error.message
        };
    }
}
