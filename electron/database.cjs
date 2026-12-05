/**
 * AccessoryPro - Electron SQLite Database Native Engine
 * Handles shop.db persistence at %APPDATA%/AccessoryPro/data/shop.db
 */

const fs = require('fs');
const path = require('path');
const initSqlJs = require('sql.js');

class DesktopDatabase {
  constructor(userDataPath) {
    this.userDataPath = userDataPath;
    this.dataDir = path.join(userDataPath, 'data');
    this.dbPath = path.join(this.dataDir, 'shop.db');
    this.db = null;
    this.ensureDirs();
  }

  ensureDirs() {
    if (!fs.existsSync(this.dataDir)) {
      fs.mkdirSync(this.dataDir, { recursive: true });
    }
  }

  async init() {
    if (this.db) return;
    this.ensureDirs();

    // Locate sql-wasm.wasm across dev, unpacked, and packaged asar paths
    const possibleWasmPaths = [
      path.join(__dirname, '../public/sql-wasm.wasm'),
      path.join(__dirname, '../dist/sql-wasm.wasm'),
      path.join(process.resourcesPath || '', 'public/sql-wasm.wasm'),
      path.join(process.resourcesPath || '', 'app.asar/public/sql-wasm.wasm'),
      path.join(process.resourcesPath || '', 'app.asar/dist/sql-wasm.wasm'),
      path.join(__dirname, '../node_modules/sql.js/dist/sql-wasm.wasm')
    ];

    let wasmBinary = null;
    for (const p of possibleWasmPaths) {
      if (fs.existsSync(p)) {
        try {
          wasmBinary = fs.readFileSync(p);
          console.log(`[Electron SQLite] Loaded sql-wasm.wasm from ${p}`);
          break;
        } catch (e) {}
      }
    }

    const SQL = await initSqlJs(wasmBinary ? { wasmBinary } : undefined);

    if (fs.existsSync(this.dbPath)) {
      const fileBuffer = fs.readFileSync(this.dbPath);
      this.db = new SQL.Database(fileBuffer);
      console.log(`[Electron SQLite] Loaded existing database from ${this.dbPath} (${fileBuffer.length} bytes)`);
    } else {
      this.db = new SQL.Database();
      console.log(`[Electron SQLite] Created fresh database at ${this.dbPath}`);
    }

    this.runInitialMigrations();
    this.save();
  }

  runInitialMigrations() {
    this.db.run(`
      PRAGMA foreign_keys = ON;

      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        applied_at TEXT NOT NULL,
        name TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS app_settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS categories (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        icon TEXT,
        gradient_from TEXT,
        gradient_to TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS products (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        sku TEXT,
        category_id TEXT,
        purchase_price REAL NOT NULL DEFAULT 0,
        selling_price REAL NOT NULL DEFAULT 0,
        stock_quantity INTEGER NOT NULL DEFAULT 0,
        minimum_stock INTEGER NOT NULL DEFAULT 5,
        supplier TEXT,
        description TEXT,
        warranty_months INTEGER DEFAULT 0,
        defective_quantity INTEGER DEFAULT 0,
        is_folder INTEGER DEFAULT 0,
        brand TEXT,
        primary_model TEXT,
        compatibility TEXT,
        variants TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL,
        FOREIGN KEY(category_id) REFERENCES categories(id) ON DELETE SET NULL
      );

      CREATE TABLE IF NOT EXISTS customers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        mobile TEXT,
        address TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS purchases (
        id TEXT PRIMARY KEY,
        product_id TEXT NOT NULL,
        quantity INTEGER NOT NULL,
        purchase_price REAL NOT NULL,
        supplier TEXT,
        invoice_number TEXT,
        purchase_date TEXT NOT NULL,
        notes TEXT,
        created_at TEXT NOT NULL,
        FOREIGN KEY(product_id) REFERENCES products(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS sales (
        id TEXT PRIMARY KEY,
        invoice_number TEXT,
        customer_id TEXT,
        customer_name TEXT,
        customer_mobile TEXT,
        subtotal REAL NOT NULL DEFAULT 0,
        discount REAL NOT NULL DEFAULT 0,
        total REAL NOT NULL DEFAULT 0,
        payment_method TEXT NOT NULL DEFAULT 'Cash',
        sale_date TEXT NOT NULL,
        notes TEXT,
        warranty_expiry TEXT,
        frp_record_id TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS sale_items (
        id TEXT PRIMARY KEY,
        sale_id TEXT NOT NULL,
        product_id TEXT NOT NULL,
        product_name TEXT NOT NULL,
        category_id TEXT,
        quantity INTEGER NOT NULL,
        selling_price REAL NOT NULL,
        purchase_price REAL NOT NULL DEFAULT 0,
        subtotal REAL NOT NULL,
        warranty_months INTEGER DEFAULT 0,
        is_repair INTEGER DEFAULT 0,
        FOREIGN KEY(sale_id) REFERENCES sales(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS ledger (
        id TEXT PRIMARY KEY,
        customer_id TEXT,
        customer_name TEXT,
        type TEXT NOT NULL,
        amount REAL NOT NULL,
        reference_id TEXT,
        notes TEXT,
        date TEXT NOT NULL,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS payments (
        id TEXT PRIMARY KEY,
        customer_id TEXT,
        customer_name TEXT,
        amount REAL NOT NULL,
        payment_method TEXT NOT NULL,
        reference TEXT,
        date TEXT NOT NULL,
        notes TEXT,
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS frp_records (
        id TEXT PRIMARY KEY,
        token_no TEXT UNIQUE NOT NULL,
        date TEXT NOT NULL,
        customer_type TEXT NOT NULL DEFAULT 'direct_customer',
        customer_name TEXT NOT NULL,
        customer_mobile TEXT NOT NULL,
        customer_aadhaar_encrypted TEXT,
        customer_address TEXT,
        id_proof_type TEXT,
        id_proof_number TEXT,
        shop_name TEXT,
        shopkeeper_name TEXT,
        shopkeeper_mobile TEXT,
        mobile_brand TEXT NOT NULL,
        model_name TEXT NOT NULL,
        baseband_version TEXT,
        android_version TEXT,
        imei1_encrypted TEXT NOT NULL,
        imei2_encrypted TEXT,
        serial_number TEXT,
        bill_status TEXT NOT NULL,
        work_type TEXT NOT NULL,
        service_charge REAL NOT NULL DEFAULT 0,
        payment_mode TEXT NOT NULL DEFAULT 'Cash',
        service_status TEXT NOT NULL DEFAULT 'Completed',
        technician_notes TEXT,
        declaration_accepted INTEGER NOT NULL DEFAULT 1,
        verified_by TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_products_name ON products(name);
      CREATE INDEX IF NOT EXISTS idx_products_sku ON products(sku);
      CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);
      CREATE INDEX IF NOT EXISTS idx_sales_invoice ON sales(invoice_number);
      CREATE INDEX IF NOT EXISTS idx_sales_date ON sales(sale_date);
      CREATE INDEX IF NOT EXISTS idx_sale_items_sale ON sale_items(sale_id);
      CREATE INDEX IF NOT EXISTS idx_sale_items_product ON sale_items(product_id);
      CREATE INDEX IF NOT EXISTS idx_customers_mobile ON customers(mobile);
      CREATE INDEX IF NOT EXISTS idx_customers_name ON customers(name);
      CREATE INDEX IF NOT EXISTS idx_frp_token ON frp_records(token_no);
      CREATE INDEX IF NOT EXISTS idx_frp_date ON frp_records(date);
    `);
  }

  save() {
    if (!this.db) return;
    try {
      const data = this.db.export();
      const buffer = Buffer.from(data);
      fs.writeFileSync(this.dbPath, buffer);
    } catch (err) {
      console.error('[Electron SQLite] Failed to write shop.db to disk:', err);
    }
  }

  run(sql, params) {
    if (!this.db) throw new Error('Database not initialized');
    this.db.run(sql, params);
    this.save();
  }

  query(sql, params) {
    if (!this.db) throw new Error('Database not initialized');
    const stmt = this.db.prepare(sql);
    if (params) {
      stmt.bind(params);
    }
    const rows = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject());
    }
    stmt.free();
    return rows;
  }

  transaction(operations) {
    if (!this.db) throw new Error('Database not initialized');
    try {
      this.db.run('BEGIN TRANSACTION;');
      for (const op of operations) {
        this.db.run(op.sql, op.params);
      }
      this.db.run('COMMIT;');
      this.save();
      return true;
    } catch (err) {
      console.error('[Electron SQLite] Transaction rollback:', err);
      try {
        this.db.run('ROLLBACK;');
      } catch (rErr) {}
      throw err;
    }
  }

  integrityCheck() {
    if (!this.db) return { ok: false, message: 'Database not open' };
    try {
      const res = this.db.exec('PRAGMA integrity_check;');
      if (res.length > 0 && res[0].values && res[0].values[0]) {
        const val = res[0].values[0][0];
        const ok = val === 'ok';
        return { ok, message: ok ? 'SQLite integrity verified: 100% OK' : String(val) };
      }
      return { ok: true, message: 'Integrity check passed' };
    } catch (e) {
      return { ok: false, message: e.message };
    }
  }

  getStats() {
    if (!this.db) throw new Error('Database not open');
    const integrity = this.integrityCheck();
    const pCount = this.query('SELECT COUNT(*) as count FROM products')[0]?.count || 0;
    const cCount = this.query('SELECT COUNT(*) as count FROM categories')[0]?.count || 0;
    const sCount = this.query('SELECT COUNT(*) as count FROM sales')[0]?.count || 0;
    const puCount = this.query('SELECT COUNT(*) as count FROM purchases')[0]?.count || 0;
    const cuCount = this.query('SELECT COUNT(*) as count FROM customers')[0]?.count || 0;
    const fCount = this.query('SELECT COUNT(*) as count FROM frp_records')[0]?.count || 0;
    const lCount = this.query('SELECT COUNT(*) as count FROM ledger')[0]?.count || 0;

    let sizeKb = 0;
    try {
      if (fs.existsSync(this.dbPath)) {
        sizeKb = Math.round(fs.statSync(this.dbPath).size / 1024);
      }
    } catch (e) {}

    return {
      storageType: 'SQLite Native (shop.db)',
      dbPath: this.dbPath,
      databaseSizeKb: sizeKb,
      productsCount: pCount,
      categoriesCount: cCount,
      salesCount: sCount,
      purchasesCount: puCount,
      customersCount: cuCount,
      frpRecordsCount: fCount,
      ledgerCount: lCount,
      isIntegrityOk: integrity.ok
    };
  }
}

module.exports = DesktopDatabase;
