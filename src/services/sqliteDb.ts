/**
 * AccessoryPro - SQLite Core Database Engine
 * Dual-Mode Engine:
 * 1. Electron Desktop Native Mode (shop.db file at %APPDATA%/AccessoryPro/data/shop.db via secure IPC bridge)
 * 2. In-Browser / WebAssembly SQLite Mode (sql.js with IndexedDB persistent binary mirror)
 */

import initSqlJs, { Database } from 'sql.js';
import { getIndexedDBItem, setIndexedDBItem } from '../lib/localDb';

export interface SqlQueryResult<T = any> {
  columns: string[];
  values: any[][];
  rows: T[];
}

export interface DatabaseStats {
  storageType: string;
  dbPath?: string;
  databaseSizeKb: number;
  productsCount: number;
  categoriesCount: number;
  salesCount: number;
  purchasesCount: number;
  customersCount: number;
  frpRecordsCount: number;
  ledgerCount: number;
  isIntegrityOk: boolean;
}

const SQLITE_BINARY_STORAGE_KEY = 'ap_sqlite_shop_db_bin';
const SQL_JS_VERSION = '1.14.2';
const SQL_INIT_TIMEOUT_MS = 4000;

function isValidWasmBinary(buf: ArrayBuffer): boolean {
  if (!buf || buf.byteLength < 8) return false;
  const header = new Uint8Array(buf, 0, 4);
  return header[0] === 0x00 && header[1] === 0x61 && header[2] === 0x73 && header[3] === 0x6d;
}

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${ms}ms`));
    }, ms);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

// Migration scripts in sequential order
export const MIGRATIONS = [
  {
    version: 1,
    name: '001_initial_schema',
    sql: `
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

      CREATE TABLE IF NOT EXISTS suppliers (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        mobile TEXT,
        address TEXT,
        notes TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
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
        type TEXT NOT NULL, -- 'SALE', 'PAYMENT', 'PROCUREMENT', 'WARRANTY', 'DEBIT', 'CREDIT'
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

      -- High-Performance Search Indexes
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
      CREATE INDEX IF NOT EXISTS idx_frp_customer_name ON frp_records(customer_name);
      CREATE INDEX IF NOT EXISTS idx_frp_customer_mobile ON frp_records(customer_mobile);
      CREATE INDEX IF NOT EXISTS idx_ledger_date ON ledger(date);
      CREATE INDEX IF NOT EXISTS idx_purchases_date ON purchases(purchase_date);
    `
  },
  {
    version: 2,
    name: '002_add_min_sell_price_column',
    sql: `ALTER TABLE products ADD COLUMN min_sell_price REAL DEFAULT NULL;`
  },
  {
    version: 3,
    name: '003_add_frp_document_photo',
    sql: `ALTER TABLE frp_records ADD COLUMN document_photo_encrypted TEXT DEFAULT '';`
  },
  {
    version: 4,
    name: '004_add_khata_expenses_galla',
    sql: `
      CREATE TABLE IF NOT EXISTS khata_parties (
        id TEXT PRIMARY KEY,
        name TEXT NOT NULL,
        phone TEXT NOT NULL DEFAULT '',
        party_type TEXT NOT NULL DEFAULT 'customer',
        shop_name TEXT DEFAULT '',
        address TEXT DEFAULT '',
        notes TEXT DEFAULT '',
        due_date TEXT DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS khata_entries (
        id TEXT PRIMARY KEY,
        party_id TEXT NOT NULL,
        party_name TEXT NOT NULL,
        entry_type TEXT NOT NULL,
        amount REAL NOT NULL DEFAULT 0,
        payment_mode TEXT DEFAULT 'Cash',
        description TEXT DEFAULT '',
        reference_tx_id TEXT DEFAULT '',
        date TEXT NOT NULL,
        recorded_by TEXT DEFAULT '',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS shop_expenses (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT 'Other',
        amount REAL NOT NULL DEFAULT 0,
        payment_mode TEXT NOT NULL DEFAULT 'Cash',
        date TEXT NOT NULL,
        notes TEXT DEFAULT '',
        recorded_by TEXT DEFAULT '',
        created_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS galla_closings (
        id TEXT PRIMARY KEY,
        date_key TEXT UNIQUE NOT NULL,
        opening_cash REAL NOT NULL DEFAULT 0,
        cash_sales REAL NOT NULL DEFAULT 0,
        upi_sales REAL NOT NULL DEFAULT 0,
        credit_sales REAL NOT NULL DEFAULT 0,
        khata_cash_in REAL NOT NULL DEFAULT 0,
        khata_upi_in REAL NOT NULL DEFAULT 0,
        cash_expenses REAL NOT NULL DEFAULT 0,
        upi_expenses REAL NOT NULL DEFAULT 0,
        expected_cash REAL NOT NULL DEFAULT 0,
        actual_cash REAL NOT NULL DEFAULT 0,
        difference REAL NOT NULL DEFAULT 0,
        notes TEXT DEFAULT '',
        closed_by TEXT DEFAULT '',
        closed_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_khata_parties_phone ON khata_parties(phone);
      CREATE INDEX IF NOT EXISTS idx_khata_entries_party ON khata_entries(party_id);
      CREATE INDEX IF NOT EXISTS idx_khata_entries_date ON khata_entries(date);
      CREATE INDEX IF NOT EXISTS idx_shop_expenses_date ON shop_expenses(date);
      CREATE INDEX IF NOT EXISTS idx_galla_closings_date ON galla_closings(date_key);
    `
  },
  {
    version: 5,
    name: '005_add_repair_jobs',
    sql: `
      CREATE TABLE IF NOT EXISTS repair_jobs (
        id TEXT PRIMARY KEY,
        job_token TEXT UNIQUE NOT NULL,
        customer_name TEXT NOT NULL,
        customer_phone TEXT NOT NULL DEFAULT '',
        device_brand TEXT NOT NULL DEFAULT '',
        device_model TEXT NOT NULL DEFAULT '',
        imei_or_serial TEXT DEFAULT '',
        passcode_note TEXT DEFAULT '',
        problem_description TEXT NOT NULL DEFAULT '',
        accessories_json TEXT DEFAULT '[]',
        estimated_cost REAL NOT NULL DEFAULT 0,
        advance_paid REAL NOT NULL DEFAULT 0,
        advance_mode TEXT DEFAULT 'Cash',
        final_cost REAL NOT NULL DEFAULT 0,
        status TEXT NOT NULL DEFAULT 'Pending',
        technician_name TEXT DEFAULT '',
        technician_notes TEXT DEFAULT '',
        expected_delivery_date TEXT DEFAULT '',
        delivered_at TEXT DEFAULT '',
        billed_tx_id TEXT DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      CREATE INDEX IF NOT EXISTS idx_repair_jobs_status ON repair_jobs(status);
      CREATE INDEX IF NOT EXISTS idx_repair_jobs_phone ON repair_jobs(customer_phone);
      CREATE INDEX IF NOT EXISTS idx_repair_jobs_token ON repair_jobs(job_token);
    `
  },
  {
    version: 6,
    name: '006_add_universal_glass_columns',
    sql: `
      ALTER TABLE products ADD COLUMN box_code TEXT DEFAULT '';
      ALTER TABLE products ADD COLUMN glass_type TEXT DEFAULT '';
      ALTER TABLE products ADD COLUMN compatible_models TEXT DEFAULT '';
      CREATE INDEX IF NOT EXISTS idx_products_box_code ON products(box_code);
    `
  },
  {
    version: 7,
    name: '007_add_repair_job_parts_and_frp_link',
    sql: `
      ALTER TABLE repair_jobs ADD COLUMN parts_used_json TEXT DEFAULT '[]';
      ALTER TABLE repair_jobs ADD COLUMN linked_frp_record_id TEXT DEFAULT '';
      ALTER TABLE repair_jobs ADD COLUMN linked_frp_token_no TEXT DEFAULT '';
    `
  },
  {
    version: 8,
    name: '008_add_category_subtags_and_product_subtag',
    sql: `
      ALTER TABLE categories ADD COLUMN sub_tags TEXT DEFAULT '[]';
      ALTER TABLE categories ADD COLUMN is_service_only INTEGER DEFAULT 0;
      ALTER TABLE categories ADD COLUMN sort_order INTEGER DEFAULT 99;
      ALTER TABLE products ADD COLUMN sub_tag TEXT DEFAULT '';
    `
  },
  {
    version: 9,
    name: '009_add_frp_drive_sheet_urls',
    sql: `
      ALTER TABLE frp_records ADD COLUMN file_url TEXT DEFAULT '';
      ALTER TABLE frp_records ADD COLUMN sheet_url TEXT DEFAULT '';
      ALTER TABLE frp_records ADD COLUMN drive_sync_status TEXT DEFAULT '';
      ALTER TABLE frp_records ADD COLUMN drive_file_name TEXT DEFAULT '';
    `
  },
  {
    version: 10,
    name: '010_add_frp_drive_sync_error',
    sql: `
      ALTER TABLE frp_records ADD COLUMN drive_sync_error TEXT DEFAULT '';
    `
  },
  {
    version: 11,
    name: '011_add_frp_slip_and_doc_drive_urls',
    sql: `
      ALTER TABLE frp_records ADD COLUMN slip_drive_url TEXT DEFAULT '';
      ALTER TABLE frp_records ADD COLUMN doc_drive_url TEXT DEFAULT '';
    `
  },
  {
    version: 12,
    name: '012_add_deleted_ids_tombstones',
    sql: `
      CREATE TABLE IF NOT EXISTS deleted_ids (
        id TEXT PRIMARY KEY,
        collection TEXT NOT NULL,
        doc_id TEXT NOT NULL,
        deleted_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_deleted_ids_collection ON deleted_ids(collection);
      CREATE INDEX IF NOT EXISTS idx_deleted_ids_doc_id ON deleted_ids(doc_id);
    `
  }
];

class SqliteEngine {
  private db: Database | null = null;
  private initPromise: Promise<void> | null = null;
  private isElectron: boolean = false;
  private isFallbackMode: boolean = false;

  constructor() {
    this.isElectron = typeof window !== 'undefined' && !!(window as any).electronAPI;
  }

  public isAvailable(): boolean {
    return this.isElectron || (!this.isFallbackMode && this.db !== null);
  }

  private async loadSqlModule(): Promise<any | null> {
    let localWasmValid = false;

    // Strategy 1: Load local cached ./sql-wasm.wasm (instant from Service Worker cache when offline)
    for (const wasmUrl of ['./sql-wasm.wasm', '/sql-wasm.wasm']) {
      try {
        const resp = await fetch(wasmUrl);
        if (!resp.ok) continue;
        const wasmBinary = await resp.arrayBuffer();
        if (!isValidWasmBinary(wasmBinary)) {
          console.warn(`WASM binary at ${wasmUrl} is invalid (non-WASM response), skipping.`);
          continue;
        }
        localWasmValid = true;
        return await withTimeout(initSqlJs({ wasmBinary }), SQL_INIT_TIMEOUT_MS, 'initSqlJs(local wasmBinary)');
      } catch (err1) {
        console.warn(`WASM local binary init (${wasmUrl}) skipped:`, err1);
        // If a valid local WASM binary failed inside initSqlJs, avoid re-running identical runtime init
        if (localWasmValid) {
          return null;
        }
      }
    }

    // Strategy 2: Load with relative locateFile
    try {
      return await withTimeout(
        initSqlJs({ locateFile: (file) => `./${file}` }),
        SQL_INIT_TIMEOUT_MS,
        'initSqlJs(relative locateFile)'
      );
    } catch (err2) {
      console.warn('WASM locateFile attempt 2 skipped:', err2);
    }

    // Strategy 3: Version-matched CDN locateFile (only when online so offline boot never stalls)
    if (typeof navigator === 'undefined' || navigator.onLine) {
      try {
        return await withTimeout(
          initSqlJs({
            locateFile: (file) => `https://cdnjs.cloudflare.com/ajax/libs/sql.js/${SQL_JS_VERSION}/${file}`
          }),
          SQL_INIT_TIMEOUT_MS,
          'initSqlJs(CDN locateFile)'
        );
      } catch (err3) {
        console.warn('WASM CDN locateFile attempt 3 skipped:', err3);
      }
    }

    return null;
  }

  public async init(): Promise<void> {
    if (this.initPromise) return this.initPromise;

    this.initPromise = (async () => {
      try {
        if (this.isElectron) {
          console.log('⚡ Connected to Electron Native SQLite Bridge (%APPDATA%/AccessoryPro/data/shop.db)');
          try {
            await (window as any).electronAPI.dbInit();
            return;
          } catch (e) {
            console.warn('Electron dbInit failed, falling back to in-browser storage:', e);
          }
        }

        console.log('🔄 Initializing SQLite Engine (sql.js)...');
        const SQL = await this.loadSqlModule();

        if (SQL && typeof SQL.Database === 'function') {
          try {
            // Try to load existing binary snapshot from IndexedDB
            let binaryData: Uint8Array | null = null;
            try {
              const storedBin = await getIndexedDBItem<Uint8Array | number[]>(SQLITE_BINARY_STORAGE_KEY);
              if (storedBin) {
                binaryData = storedBin instanceof Uint8Array ? storedBin : new Uint8Array(storedBin);
              }
            } catch (err) {
              console.warn('Could not read binary SQLite database from IndexedDB:', err);
            }

            const isFreshDb = !(binaryData && binaryData.length > 0);
            if (!isFreshDb && binaryData) {
              this.db = new SQL.Database(binaryData);
              console.log(`✅ Loaded existing SQLite shop.db from persistent IndexedDB (${Math.round(binaryData.length / 1024)} KB)`);
            } else {
              this.db = new SQL.Database();
              console.log('✨ Created fresh SQLite shop.db database instance');
            }

            // Run migrations and only persist on startup if fresh or new migrations applied
            const migrated = await this.runMigrations();
            if (isFreshDb || migrated) {
              await this.persist();
            }
            this.attachUnloadFlush();
            return;
          } catch (dbErr) {
            console.warn('Failed to initialize SQLite Database instance, falling back to local/cloud state:', dbErr);
            this.db = null;
          }
        }
      } catch (outerErr) {
        console.warn('SQLite engine init encountered an error, activating fallback mode:', outerErr);
        this.db = null;
      }

      // Fallback mode if WASM is unavailable or fails in current browser/production bundle
      console.warn('🛡️ WebAssembly SQLite unavailable. Continuing with live Firestore + local storage fallback.');
      this.isFallbackMode = true;
    })();

    return this.initPromise;
  }

  private persistChain: Promise<void> = Promise.resolve();
  private unloadAttached = false;

  private attachUnloadFlush(): void {
    if (this.unloadAttached || typeof window === 'undefined') return;
    this.unloadAttached = true;
    const flushNow = () => {
      void this.persist();
    };
    window.addEventListener('pagehide', flushNow);
    window.addEventListener('beforeunload', flushNow);
  }

  private schedulePersist(): void {
    if (this.isElectron || !this.db) return;
    void this.persist();
  }

  private async runMigrations(): Promise<boolean> {
    if (!this.db) return false;
    let appliedAny = false;
    
    // Create migrations table if not exists
    this.db.run(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        applied_at TEXT NOT NULL,
        name TEXT NOT NULL
      );
    `);

    // Get current applied versions
    const res = this.db.exec("SELECT version FROM schema_migrations ORDER BY version ASC");
    const appliedVersions = new Set<number>();
    if (res.length > 0 && res[0].values) {
      res[0].values.forEach(val => appliedVersions.add(val[0] as number));
    }

    for (const mig of MIGRATIONS) {
      if (!appliedVersions.has(mig.version)) {
        appliedAny = true;
        console.log(`Applying SQLite Migration ${mig.version}: ${mig.name}...`);
        try {
          this.db.run(mig.sql);
        } catch (migErr: any) {
          // Ignore duplicate column error if schema already contains the column
          const msg = String(migErr?.message || migErr || '').toLowerCase();
          if (!msg.includes('duplicate column name')) {
            throw migErr;
          }
        }
        this.db.run(
          "INSERT INTO schema_migrations (version, applied_at, name) VALUES (?, ?, ?)",
          [mig.version, new Date().toISOString(), mig.name]
        );
      }
    }
    return appliedAny;
  }

  public async persist(): Promise<void> {
    if (this.isElectron) {
      // In electron, file is synced automatically on disk
      return;
    }
    if (!this.db) return;

    this.persistChain = this.persistChain.then(async () => {
      if (!this.db) return;
      try {
        const data = this.db.export();
        await setIndexedDBItem(SQLITE_BINARY_STORAGE_KEY, data);
      } catch (err) {
        console.warn('Failed to save SQLite binary snapshot to IndexedDB:', err);
      }
    });

    return this.persistChain;
  }

  /**
   * Execute raw SQL statements (DDL / DML) and flush immediately to IndexedDB
   */
  public async run(sql: string, params?: any[]): Promise<void> {
    await this.init();

    if (this.isElectron) {
      return (window as any).electronAPI.dbRun(sql, params);
    }

    if (this.isFallbackMode || !this.db) return;
    this.db.run(sql, params);
    await this.persist();
  }

  /**
   * Execute a SELECT query and return strongly-typed rows
   */
  public async query<T = any>(sql: string, params?: any[]): Promise<T[]> {
    await this.init();

    if (this.isElectron) {
      return (window as any).electronAPI.dbQuery(sql, params);
    }

    if (this.isFallbackMode || !this.db) return [];
    
    const stmt = this.db.prepare(sql);
    if (params) {
      stmt.bind(params);
    }

    const rows: T[] = [];
    while (stmt.step()) {
      rows.push(stmt.getAsObject() as T);
    }
    stmt.free();
    return rows;
  }

  /**
   * Execute a batch of SQL queries inside a single atomic SQLite Transaction
   * If any statement fails, the entire transaction is rolled back.
   */
  public async transaction(operations: { sql: string; params?: any[] }[]): Promise<boolean> {
    await this.init();

    if (this.isElectron) {
      return (window as any).electronAPI.dbTransaction(operations);
    }

    if (this.isFallbackMode || !this.db) return false;

    try {
      this.db.run('BEGIN TRANSACTION;');
      for (const op of operations) {
        this.db.run(op.sql, op.params);
      }
      this.db.run('COMMIT;');
      await this.persist();
      return true;
    } catch (error) {
      console.error('Transaction failed, rolling back:', error);
      try {
        this.db.run('ROLLBACK;');
      } catch (rollbackErr) {
        console.error('Rollback error:', rollbackErr);
      }
      throw error;
    }
  }

  /**
   * Check SQLite database health using PRAGMA integrity_check
   */
  public async checkIntegrity(): Promise<{ ok: boolean; message: string }> {
    await this.init();

    if (this.isElectron) {
      return (window as any).electronAPI.dbIntegrityCheck();
    }

    if (this.isFallbackMode || !this.db) {
      return { ok: true, message: 'Fallback mode active (Firestore Cloud + Local Storage)' };
    }
    
    try {
      const res = this.db.exec('PRAGMA integrity_check;');
      if (res.length > 0 && res[0].values && res[0].values[0]) {
        const val = res[0].values[0][0];
        const ok = val === 'ok';
        return { ok, message: ok ? 'SQLite integrity verified: 100% OK' : String(val) };
      }
      return { ok: true, message: 'Integrity check passed' };
    } catch (e: any) {
      return { ok: false, message: e?.message || 'Integrity check error' };
    }
  }

  /**
   * Return real-time database statistics
   */
  public async getStats(): Promise<DatabaseStats> {
    await this.init();

    if (this.isElectron) {
      return (window as any).electronAPI.dbStats();
    }

    if (this.isFallbackMode || !this.db) {
      return {
        storageType: 'Firestore Cloud + Local Mirror (SQLite Fallback)',
        dbPath: 'In-memory / Local Storage',
        databaseSizeKb: 0,
        productsCount: 0,
        categoriesCount: 0,
        salesCount: 0,
        purchasesCount: 0,
        customersCount: 0,
        frpRecordsCount: 0,
        ledgerCount: 0,
        isIntegrityOk: true
      };
    }

    const integrity = await this.checkIntegrity();
    
    const [pCount] = await this.query<{ count: number }>('SELECT COUNT(*) as count FROM products');
    const [cCount] = await this.query<{ count: number }>('SELECT COUNT(*) as count FROM categories');
    const [sCount] = await this.query<{ count: number }>('SELECT COUNT(*) as count FROM sales');
    const [puCount] = await this.query<{ count: number }>('SELECT COUNT(*) as count FROM purchases');
    const [cuCount] = await this.query<{ count: number }>('SELECT COUNT(*) as count FROM customers');
    const [fCount] = await this.query<{ count: number }>('SELECT COUNT(*) as count FROM frp_records');
    const [lCount] = await this.query<{ count: number }>('SELECT COUNT(*) as count FROM ledger');

    let sizeKb = 15;
    if (this.db) {
      try {
        const binary = this.db.export();
        sizeKb = Math.round(binary.length / 1024);
      } catch (e) {
        // ignore
      }
    }

    return {
      storageType: 'SQLite (WebAssembly / shop.db)',
      dbPath: 'shop.db (IndexedDB Persistent Mirror)',
      databaseSizeKb: sizeKb,
      productsCount: pCount?.count || 0,
      categoriesCount: cCount?.count || 0,
      salesCount: sCount?.count || 0,
      purchasesCount: puCount?.count || 0,
      customersCount: cuCount?.count || 0,
      frpRecordsCount: fCount?.count || 0,
      ledgerCount: lCount?.count || 0,
      isIntegrityOk: integrity.ok
    };
  }

  /**
   * Exports raw binary SQLite database bytes for .db backup
   */
  public async exportDatabaseBinary(): Promise<Uint8Array> {
    await this.init();
    if (this.isFallbackMode || !this.db) throw new Error('SQLite database is unavailable in fallback mode');
    return this.db.export();
  }

  /**
   * Restores database from binary SQLite Uint8Array
   */
  public async importDatabaseBinary(data: Uint8Array): Promise<boolean> {
    await this.init();
    if (this.db) {
      // Re-create db from provided binary
      try {
        const SQL = await this.loadSqlModule();
        if (!SQL || typeof SQL.Database !== 'function') {
          throw new Error('SQLite WASM runtime unavailable');
        }
        const tempDb = new SQL.Database(data);
        const check = tempDb.exec('PRAGMA integrity_check;');
        if (check.length === 0 || check[0].values[0][0] !== 'ok') {
          throw new Error('Corrupted SQLite binary database file');
        }
        this.db = tempDb;
        await this.runMigrations();
        await this.persist();
        return true;
      } catch (err) {
        console.error('Failed to import database binary:', err);
        throw err;
      }
    }
    return false;
  }
}

export const sqliteDb = new SqliteEngine();
