/**
 * AccessoryPro - SQLite Repository & Data Access Layer
 * Maps normalized SQLite tables directly to application entities with full ACID transaction guarantees.
 */

import { sqliteDb } from './sqliteDb';
import {
  Product,
  Category,
  Transaction,
  FrpRecord,
  KhataParty,
  KhataEntry,
  ShopExpense,
  GallaClosing,
  RepairJob,
  ShopProfile,
  DEFAULT_SHOP_PROFILE,
  DEFAULT_CATEGORIES
} from '../types';
import { encryptSensitiveField, decryptSensitiveField, encryptDatabasePayload, decryptDatabasePayload } from './encryptionService';

export interface AutoBackupConfig {
  frequency: 'off' | 'daily' | 'weekly';
  backupDirectory: string;
  retentionCount: number;
  lastBackupDate?: string;
}

export class DbRepository {
  private static frpSaveQueue: Promise<void> = Promise.resolve();

  // =========================================================================
  // 1. CATEGORIES REPOSITORY
  // =========================================================================

  static async getCategories(): Promise<Category[]> {
    await sqliteDb.init();
    const rows = await sqliteDb.query<any>(
      'SELECT * FROM categories ORDER BY COALESCE(sort_order, 99) ASC, created_at ASC'
    );
    if (rows.length === 0) {
      // Seed default categories
      for (const cat of DEFAULT_CATEGORIES) {
        await this.saveCategory(cat);
      }
      return DEFAULT_CATEGORIES;
    }

    return rows.map((r) => {
      let subTags: string[] = [];
      try {
        if (r.sub_tags) {
          const parsed = JSON.parse(r.sub_tags);
          if (Array.isArray(parsed)) {
            subTags = parsed.filter((t: any) => typeof t === 'string' && t.trim()).map((t: string) => t.trim());
          }
        }
      } catch {
        subTags = [];
      }
      return {
        key: r.id,
        name: r.name,
        icon: r.icon || 'Layers',
        gradientFrom: r.gradient_from || '#5B8DEF',
        gradientTo: r.gradient_to || '#2DD4BF',
        subTags,
        isServiceOnly: Boolean(r.is_service_only),
        sortOrder: typeof r.sort_order === 'number' ? r.sort_order : 99
      };
    });
  }

  static async saveCategory(cat: Category): Promise<void> {
    const now = new Date().toISOString();
    const subTagsJson = JSON.stringify(Array.isArray(cat.subTags) ? cat.subTags : []);
    const isServiceOnlyVal = cat.isServiceOnly ? 1 : 0;
    const sortOrderVal = typeof cat.sortOrder === 'number' ? cat.sortOrder : 99;
    await sqliteDb.run(
      `INSERT INTO categories (id, name, icon, gradient_from, gradient_to, sub_tags, is_service_only, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         icon = excluded.icon,
         gradient_from = excluded.gradient_from,
         gradient_to = excluded.gradient_to,
         sub_tags = excluded.sub_tags,
         is_service_only = excluded.is_service_only,
         sort_order = excluded.sort_order,
         updated_at = excluded.updated_at;`,
      [cat.key, cat.name, cat.icon, cat.gradientFrom, cat.gradientTo, subTagsJson, isServiceOnlyVal, sortOrderVal, now, now]
    );
    await sqliteDb.persist();
  }

  static async updateCategory(key: string, updates: Partial<Category>): Promise<void> {
    const now = new Date().toISOString();
    const existing = (await sqliteDb.query<any>('SELECT * FROM categories WHERE id = ?', [key]))[0];
    if (!existing) return;

    const nextSubTags =
      updates.subTags !== undefined
        ? JSON.stringify(updates.subTags)
        : (existing.sub_tags ?? '[]');
    const nextIsServiceOnly =
      updates.isServiceOnly !== undefined
        ? (updates.isServiceOnly ? 1 : 0)
        : (existing.is_service_only ?? 0);
    const nextSortOrder =
      updates.sortOrder !== undefined
        ? updates.sortOrder
        : (existing.sort_order ?? 99);

    await sqliteDb.run(
      `UPDATE categories SET 
         name = ?, 
         icon = ?, 
         gradient_from = ?, 
         gradient_to = ?,
         sub_tags = ?,
         is_service_only = ?,
         sort_order = ?,
         updated_at = ? 
       WHERE id = ?`,
      [
        updates.name !== undefined ? updates.name : existing.name,
        updates.icon !== undefined ? updates.icon : existing.icon,
        updates.gradientFrom !== undefined ? updates.gradientFrom : existing.gradient_from,
        updates.gradientTo !== undefined ? updates.gradientTo : existing.gradient_to,
        nextSubTags,
        nextIsServiceOnly,
        nextSortOrder,
        now,
        key
      ]
    );
    await sqliteDb.persist();
  }

  static async deleteCategory(key: string, moveTargetKey: string = 'other'): Promise<void> {
    await sqliteDb.transaction([
      { sql: 'UPDATE products SET category_id = ? WHERE category_id = ?', params: [moveTargetKey, key] },
      { sql: 'DELETE FROM categories WHERE id = ?', params: [key] }
    ]);
  }

  // =========================================================================
  // 2. PRODUCTS REPOSITORY
  // =========================================================================

  static async getProducts(): Promise<Product[]> {
    await sqliteDb.init();
    const rows = await sqliteDb.query<any>('SELECT * FROM products ORDER BY updated_at DESC');
    return rows.map((r) => this.mapProductFromRow(r));
  }

  private static mapProductFromRow(r: any): Product {
    let variants = undefined;
    let compatibility = undefined;
    try {
      if (r.variants) variants = JSON.parse(r.variants);
    } catch (e) {}
    try {
      if (r.compatibility) compatibility = JSON.parse(r.compatibility);
    } catch (e) {}

    return {
      id: r.id,
      name: r.name,
      sku: r.sku || '',
      categoryKey: r.category_id || 'other',
      quantity: r.stock_quantity || 0,
      purchaseCost: r.purchase_price || 0,
      recommendedSellPrice: r.selling_price || 0,
      minSellPrice: r.min_sell_price !== undefined && r.min_sell_price !== null ? r.min_sell_price : null,
      warrantyMonths: r.warranty_months || 0,
      defectiveQuantity: r.defective_quantity || 0,
      isFolder: !!r.is_folder,
      brand: r.brand || undefined,
      primaryModel: r.primary_model || undefined,
      compatibility: compatibility || undefined,
      variants: variants || undefined,
      boxCode: r.box_code || undefined,
      glassType: r.glass_type || undefined,
      compatibleModels: r.compatible_models || undefined,
      subTag: r.sub_tag || undefined,
      lastUpdated: r.updated_at || r.created_at || new Date().toISOString()
    };
  }

  static async saveProduct(prod: Product): Promise<void> {
    const now = new Date().toISOString();
    const variantsStr = prod.variants ? JSON.stringify(prod.variants) : null;
    const compatStr = prod.compatibility ? JSON.stringify(prod.compatibility) : null;
    const minSellPriceVal = prod.minSellPrice !== undefined && prod.minSellPrice !== null ? prod.minSellPrice : null;

    await sqliteDb.run(
      `INSERT INTO products (
         id, name, sku, category_id, purchase_price, selling_price,
         stock_quantity, minimum_stock, min_sell_price, description, warranty_months,
         defective_quantity, is_folder, brand, primary_model,
         compatibility, variants, box_code, glass_type, compatible_models, sub_tag,
         created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         sku = excluded.sku,
         category_id = excluded.category_id,
         purchase_price = excluded.purchase_price,
         selling_price = excluded.selling_price,
         stock_quantity = excluded.stock_quantity,
         minimum_stock = excluded.minimum_stock,
         min_sell_price = excluded.min_sell_price,
         description = excluded.description,
         warranty_months = excluded.warranty_months,
         defective_quantity = excluded.defective_quantity,
         is_folder = excluded.is_folder,
         brand = excluded.brand,
         primary_model = excluded.primary_model,
         compatibility = excluded.compatibility,
         variants = excluded.variants,
         box_code = excluded.box_code,
         glass_type = excluded.glass_type,
         compatible_models = excluded.compatible_models,
         sub_tag = excluded.sub_tag,
         updated_at = excluded.updated_at;`,
      [
        prod.id,
        prod.name,
        prod.sku || '',
        prod.categoryKey || 'other',
        prod.purchaseCost || 0,
        prod.recommendedSellPrice || 0,
        prod.quantity || 0,
        5,
        minSellPriceVal,
        '',
        prod.warrantyMonths || 0,
        prod.defectiveQuantity || 0,
        prod.isFolder ? 1 : 0,
        prod.brand || '',
        prod.primaryModel || '',
        compatStr,
        variantsStr,
        prod.boxCode || '',
        prod.glassType || '',
        prod.compatibleModels || '',
        prod.subTag || '',
        now,
        now
      ]
    );
  }

  static async updateProductFields(id: string, updates: Partial<Product>): Promise<void> {
    const now = new Date().toISOString();
    const existing = (await sqliteDb.query<any>('SELECT * FROM products WHERE id = ?', [id]))[0];
    if (!existing) return;

    const name = updates.name !== undefined ? updates.name : existing.name;
    const sku = updates.sku !== undefined ? updates.sku : existing.sku;
    const category_id = updates.categoryKey !== undefined ? updates.categoryKey : existing.category_id;
    const purchase_price = updates.purchaseCost !== undefined ? updates.purchaseCost : existing.purchase_price;
    const selling_price = updates.recommendedSellPrice !== undefined ? updates.recommendedSellPrice : existing.selling_price;
    const stock_quantity = updates.quantity !== undefined ? updates.quantity : existing.stock_quantity;
    const min_sell_price = updates.minSellPrice !== undefined ? updates.minSellPrice : (existing.min_sell_price ?? null);
    const warranty_months = updates.warrantyMonths !== undefined ? updates.warrantyMonths : existing.warranty_months;
    const defective_quantity = updates.defectiveQuantity !== undefined ? updates.defectiveQuantity : existing.defective_quantity;
    const is_folder = updates.isFolder !== undefined ? (updates.isFolder ? 1 : 0) : existing.is_folder;
    const brand = updates.brand !== undefined ? updates.brand : existing.brand;
    const primary_model = updates.primaryModel !== undefined ? updates.primaryModel : existing.primary_model;
    const compatibility = updates.compatibility !== undefined ? JSON.stringify(updates.compatibility) : existing.compatibility;
    const variants = updates.variants !== undefined ? JSON.stringify(updates.variants) : existing.variants;
    const box_code = updates.boxCode !== undefined ? updates.boxCode : (existing.box_code || '');
    const glass_type = updates.glassType !== undefined ? updates.glassType : (existing.glass_type || '');
    const compatible_models = updates.compatibleModels !== undefined ? updates.compatibleModels : (existing.compatible_models || '');
    const sub_tag = updates.subTag !== undefined ? (updates.subTag || '') : (existing.sub_tag || '');

    await sqliteDb.run(
      `UPDATE products SET
         name = ?, sku = ?, category_id = ?, purchase_price = ?, selling_price = ?,
         stock_quantity = ?, min_sell_price = ?, warranty_months = ?, defective_quantity = ?,
         is_folder = ?, brand = ?, primary_model = ?, compatibility = ?,
         variants = ?, box_code = ?, glass_type = ?, compatible_models = ?, sub_tag = ?, updated_at = ?
       WHERE id = ?`,
      [
        name, sku, category_id, purchase_price, selling_price,
        stock_quantity, min_sell_price, warranty_months, defective_quantity,
        is_folder, brand, primary_model, compatibility,
        variants, box_code, glass_type, compatible_models, sub_tag, now, id
      ]
    );
  }

  static async deleteProduct(id: string): Promise<void> {
    await sqliteDb.transaction([
      { sql: 'DELETE FROM sale_items WHERE product_id = ?', params: [id] },
      { sql: 'DELETE FROM purchases WHERE product_id = ?', params: [id] },
      { sql: 'DELETE FROM products WHERE id = ?', params: [id] }
    ]);
  }

  // =========================================================================
  // 3. TRANSACTIONS / SALES / POS ATOMIC REPOSITORY
  // =========================================================================

  static async getTransactions(): Promise<Transaction[]> {
    await sqliteDb.init();
    // Fetch combined ledger, sales, and purchases
    const salesRows = await sqliteDb.query<any>(`
      SELECT s.id, s.invoice_number, s.customer_name, s.customer_mobile, s.payment_method,
             s.sale_date, s.notes, s.warranty_expiry, s.frp_record_id,
             si.product_id, si.product_name, si.category_id, si.quantity, si.selling_price, si.warranty_months
      FROM sales s
      JOIN sale_items si ON s.id = si.sale_id
      ORDER BY s.sale_date DESC;
    `);

    const purchaseRows = await sqliteDb.query<any>(`
      SELECT p.id, p.product_id, p.quantity, p.purchase_price, p.supplier,
             p.purchase_date, p.notes, pr.name as product_name, pr.category_id
      FROM purchases p
      LEFT JOIN products pr ON p.product_id = pr.id
      ORDER BY p.purchase_date DESC;
    `);

    const txs: Transaction[] = [];

    salesRows.forEach((r) => {
      txs.push({
        id: r.id,
        type: 'sale',
        productId: r.product_id,
        productName: r.product_name || 'Item Sold',
        categoryKey: r.category_id || 'other',
        quantity: r.quantity,
        unitPrice: r.selling_price,
        date: r.sale_date,
        notes: r.notes || '',
        paymentMode: r.payment_method || 'Cash',
        customerName: r.customer_name || '',
        customerPhone: r.customer_mobile || '',
        warrantyMonths: r.warranty_months ? Number(r.warranty_months) : undefined,
        warrantyExpiry: r.warranty_expiry || undefined,
        frpRecordId: r.frp_record_id || undefined
      });
    });

    purchaseRows.forEach((r) => {
      txs.push({
        id: r.id,
        type: 'procurement',
        productId: r.product_id,
        productName: r.product_name || 'Inventory Procurement',
        categoryKey: r.category_id || 'other',
        quantity: r.quantity,
        unitPrice: r.purchase_price,
        date: r.purchase_date,
        notes: r.notes || `Procurement from ${r.supplier || 'Vendor'}`
      });
    });

    // Sort newest date first
    txs.sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime());
    return txs;
  }

  /**
   * Complete POS Sale inside a SINGLE ATOMIC SQLite TRANSACTION
   * 1. Inserts into `sales`
   * 2. Inserts into `sale_items`
   * 3. Decreases product `stock_quantity`
   * 4. Updates `ledger` and `payments`
   * 5. Updates customer record if present
   */
  static async recordSaleTransaction(tx: Transaction, customerAddress?: string, adjustStock: boolean = true): Promise<void> {
    const now = tx.date || new Date().toISOString();
    const invoiceNo = `INV-${Date.now().toString().slice(-6)}`;
    const subtotal = tx.quantity * tx.unitPrice;
    const total = subtotal;

    const ops: { sql: string; params?: any[] }[] = [
      // 1. Insert into sales
      {
        sql: `INSERT INTO sales (
                id, invoice_number, customer_id, customer_name, customer_mobile,
                subtotal, discount, total, payment_method, sale_date, notes,
                warranty_expiry, frp_record_id, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET
                customer_name = excluded.customer_name,
                customer_mobile = excluded.customer_mobile,
                subtotal = excluded.subtotal,
                total = excluded.total,
                payment_method = excluded.payment_method,
                sale_date = excluded.sale_date,
                notes = excluded.notes,
                warranty_expiry = excluded.warranty_expiry,
                frp_record_id = excluded.frp_record_id;`,
        params: [
          tx.id,
          invoiceNo,
          tx.customerPhone || tx.id,
          tx.customerName || 'Walk-in Customer',
          tx.customerPhone || '',
          subtotal,
          0,
          total,
          tx.paymentMode || 'Cash',
          now,
          tx.notes || '',
          tx.warrantyExpiry || null,
          tx.frpRecordId || null,
          now
        ]
      },
      // 2. Insert into sale_items
      {
        sql: `INSERT INTO sale_items (
                id, sale_id, product_id, product_name, category_id,
                quantity, selling_price, purchase_price, subtotal, warranty_months, is_repair
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET
                quantity = excluded.quantity,
                selling_price = excluded.selling_price,
                subtotal = excluded.subtotal;`,
        params: [
          `si_${tx.id}`,
          tx.id,
          tx.productId,
          tx.productName,
          tx.categoryKey,
          tx.quantity,
          tx.unitPrice,
          0,
          subtotal,
          tx.warrantyMonths || 0,
          tx.categoryKey === 'repairing' || tx.categoryKey === 'software_frp' ? 1 : 0
        ]
      }
    ];

    if (adjustStock) {
      // 3. Deduct stock quantity (and increment defective_quantity for warranty replacement claims)
      if (tx.type === 'warranty_claim') {
        ops.push({
          sql: `UPDATE products SET 
                  stock_quantity = MAX(0, stock_quantity - ?),
                  defective_quantity = COALESCE(defective_quantity, 0) + ?,
                  updated_at = ?
                WHERE id = ?`,
          params: [tx.quantity, tx.quantity, now, tx.productId]
        });
      } else {
        ops.push({
          sql: `UPDATE products SET 
                  stock_quantity = MAX(0, stock_quantity - ?),
                  updated_at = ?
                WHERE id = ?`,
          params: [tx.quantity, now, tx.productId]
        });
      }
    }

    // 4. Record into ledger
    ops.push({
      sql: `INSERT INTO ledger (id, customer_id, customer_name, type, amount, reference_id, notes, date, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              amount = excluded.amount,
              notes = excluded.notes,
              date = excluded.date;`,
      params: [
        `led_${tx.id}`,
        tx.customerPhone || 'walk_in',
        tx.customerName || 'Customer',
        'SALE',
        total,
        tx.id,
        `Sale: ${tx.productName} (x${tx.quantity})`,
        now,
        now
      ]
    });

    // 5. Record payment
    ops.push({
      sql: `INSERT INTO payments (id, customer_id, customer_name, amount, payment_method, reference, date, notes, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              amount = excluded.amount,
              payment_method = excluded.payment_method,
              date = excluded.date;`,
      params: [
        `pay_${tx.id}`,
        tx.customerPhone || 'walk_in',
        tx.customerName || 'Customer',
        total,
        tx.paymentMode || 'Cash',
        tx.id,
        now,
        `Payment for Order ${tx.id}`,
        now
      ]
    });

    // If customer mobile provided, insert or update customer profile
    if (tx.customerPhone && tx.customerPhone.trim().length >= 10) {
      ops.push({
        sql: `INSERT INTO customers (id, name, mobile, address, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                updated_at = excluded.updated_at;`,
        params: [
          tx.customerPhone.trim(),
          tx.customerName || 'Valued Customer',
          tx.customerPhone.trim(),
          customerAddress || '',
          now,
          now
        ]
      });
    }

    await sqliteDb.transaction(ops);
  }

  /**
   * Record Procurement / Restock inside a SINGLE ATOMIC TRANSACTION
   */
  static async recordProcurementTransaction(tx: Transaction, adjustStock: boolean = true): Promise<void> {
    const now = tx.date || new Date().toISOString();
    const ops: { sql: string; params?: any[] }[] = [
      // 1. Insert into purchases with conflict resolution
      {
        sql: `INSERT INTO purchases (id, product_id, quantity, purchase_price, supplier, invoice_number, purchase_date, notes, created_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET
                product_id = excluded.product_id,
                quantity = excluded.quantity,
                purchase_price = excluded.purchase_price,
                supplier = excluded.supplier,
                purchase_date = excluded.purchase_date,
                notes = excluded.notes;`,
        params: [
          tx.id,
          tx.productId,
          tx.quantity,
          tx.unitPrice,
          tx.notes?.includes('from') ? tx.notes : 'Supplier Batch',
          `PUR-${Date.now().toString().slice(-6)}`,
          now,
          tx.notes || 'Stock Procurement',
          now
        ]
      }
    ];

    if (adjustStock) {
      // 2. Increase stock quantity and update purchase price
      ops.push({
        sql: `UPDATE products SET 
                stock_quantity = stock_quantity + ?,
                purchase_price = ?,
                updated_at = ?
              WHERE id = ?`,
        params: [tx.quantity, tx.unitPrice, now, tx.productId]
      });
    }

    // 3. Record in ledger
    ops.push({
      sql: `INSERT INTO ledger (id, customer_id, customer_name, type, amount, reference_id, notes, date, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
            ON CONFLICT(id) DO UPDATE SET
              amount = excluded.amount,
              notes = excluded.notes,
              date = excluded.date;`,
      params: [
        `led_${tx.id}`,
        'supplier',
        'Inventory Supplier',
        'PROCUREMENT',
        tx.quantity * tx.unitPrice,
        tx.id,
        `Procurement: ${tx.productName} (x${tx.quantity})`,
        now,
        now
      ]
    });

    await sqliteDb.transaction(ops);
  }

  /**
   * Revert / Delete a transaction with full stock and ledger rollback
   */
  static async deleteTransaction(id: string, txType?: Transaction['type']): Promise<void> {
    await sqliteDb.init();
    const saleItemsRows = await sqliteDb.query<any>('SELECT * FROM sale_items WHERE sale_id = ?', [id]);
    const salesRow = (await sqliteDb.query<any>('SELECT * FROM sales WHERE id = ?', [id]))[0];
    const purchaseRow = (await sqliteDb.query<any>('SELECT * FROM purchases WHERE id = ?', [id]))[0];

    const ops: { sql: string; params?: any[] }[] = [];
    const now = new Date().toISOString();

    if (saleItemsRows.length > 0 || salesRow) {
      for (const item of saleItemsRows) {
        if (txType === 'warranty_claim') {
          ops.push({
            sql: `UPDATE products SET stock_quantity = stock_quantity + ?, defective_quantity = MAX(0, COALESCE(defective_quantity, 0) - ?), updated_at = ? WHERE id = ?`,
            params: [item.quantity, item.quantity, now, item.product_id]
          });
        } else {
          ops.push({
            sql: `UPDATE products SET stock_quantity = stock_quantity + ?, updated_at = ? WHERE id = ?`,
            params: [item.quantity, now, item.product_id]
          });
        }
      }
      ops.push({ sql: 'DELETE FROM sale_items WHERE sale_id = ?', params: [id] });
      ops.push({ sql: 'DELETE FROM sales WHERE id = ?', params: [id] });
      ops.push({ sql: 'DELETE FROM ledger WHERE reference_id = ?', params: [id] });
      ops.push({ sql: 'DELETE FROM payments WHERE reference = ?', params: [id] });
      ops.push({ sql: 'DELETE FROM khata_entries WHERE reference_tx_id = ?', params: [id] });
    } else if (purchaseRow) {
      ops.push({
        sql: `UPDATE products SET stock_quantity = MAX(0, stock_quantity - ?), updated_at = ? WHERE id = ?`,
        params: [purchaseRow.quantity, now, purchaseRow.product_id]
      });
      ops.push({ sql: 'DELETE FROM purchases WHERE id = ?', params: [id] });
      ops.push({ sql: 'DELETE FROM ledger WHERE reference_id = ?', params: [id] });
      ops.push({ sql: 'DELETE FROM khata_entries WHERE reference_tx_id = ?', params: [id] });
    } else {
      ops.push({ sql: 'DELETE FROM sale_items WHERE sale_id = ?', params: [id] });
      ops.push({ sql: 'DELETE FROM sales WHERE id = ?', params: [id] });
      ops.push({ sql: 'DELETE FROM purchases WHERE id = ?', params: [id] });
      ops.push({ sql: 'DELETE FROM ledger WHERE reference_id = ?', params: [id] });
      ops.push({ sql: 'DELETE FROM payments WHERE reference = ?', params: [id] });
      ops.push({ sql: 'DELETE FROM khata_entries WHERE reference_tx_id = ?', params: [id] });
    }

    if (ops.length > 0) {
      await sqliteDb.transaction(ops);
    }
  }

  /**
   * Permanently clear all sales, purchases, ledger, and payment records from SQLite
   */
  static async clearAllTransactions(): Promise<void> {
    await sqliteDb.transaction([
      { sql: 'DELETE FROM sale_items' },
      { sql: 'DELETE FROM sales' },
      { sql: 'DELETE FROM purchases' },
      { sql: 'DELETE FROM ledger' },
      { sql: 'DELETE FROM payments' }
    ]);
  }

  // =========================================================================
  // 4. FRP & POLICE VERIFICATION REPOSITORY (ENCRYPTED SENSITIVE FIELDS)
  // =========================================================================

  static async getFrpRecords(): Promise<FrpRecord[]> {
    await sqliteDb.init();
    const rows = await sqliteDb.query<any>('SELECT * FROM frp_records ORDER BY date DESC');
    return rows.map((r) => {
      // Decrypt sensitive fields
      const aadhar = decryptSensitiveField(r.customer_aadhaar_encrypted);
      const imei1 = decryptSensitiveField(r.imei1_encrypted);
      const imei2 = decryptSensitiveField(r.imei2_encrypted);
      const docPhoto = r.document_photo_encrypted ? decryptSensitiveField(r.document_photo_encrypted) : '';

      const fileUrl = r.file_url || '';
      const slipDriveUrl = r.slip_drive_url || '';
      const docDriveUrl = r.doc_drive_url || '';
      const sheetUrl = r.sheet_url || '';
      const resolvedPhotoUrl =
        docPhoto &&
        docPhoto !== docDriveUrl &&
        docPhoto !== fileUrl &&
        docPhoto !== slipDriveUrl
          ? docPhoto
          : undefined;

      return {
        id: r.id,
        tokenNo: r.token_no,
        date: r.date,
        customerType: r.customer_type as any,
        customerName: r.customer_name,
        customerMobile: r.customer_mobile,
        customerAadhar: aadhar,
        customerAddress: r.customer_address || '',
        idProofType: r.id_proof_type || 'Aadhaar Card',
        idProofNumber: r.id_proof_number || '',
        customerPhotoUrl: resolvedPhotoUrl,
        fileUrl: fileUrl || slipDriveUrl || docDriveUrl || undefined,
        slipDriveUrl: slipDriveUrl || undefined,
        docDriveUrl: docDriveUrl || undefined,
        sheetUrl: sheetUrl || undefined,
        driveSyncStatus: (r.drive_sync_status || undefined) as FrpRecord['driveSyncStatus'],
        driveSyncError: r.drive_sync_error || undefined,
        driveFileName: r.drive_file_name || undefined,
        shopName: r.shop_name || '',
        shopkeeperName: r.shopkeeper_name || '',
        shopkeeperMobile: r.shopkeeper_mobile || '',
        mobileBrand: r.mobile_brand,
        modelName: r.model_name,
        basebandVersion: r.baseband_version || '',
        androidVersion: r.android_version || '',
        imei1: imei1 || 'N/A',
        imei2: imei2 || '',
        serialNumber: r.serial_number || '',
        billStatus: r.bill_status,
        workType: r.work_type,
        charge: r.service_charge || 0,
        paymentMode: r.payment_mode || 'Cash',
        status: r.service_status || 'Completed',
        technicianNotes: r.technician_notes || '',
        declarationAccepted: !!r.declaration_accepted,
        verifiedBy: r.verified_by || 'Rahul (Owner)'
      };
    });
  }

  private static buildTimestampFrpTokenNo(): string {
    return `FRP-${Date.now().toString().slice(-6)}-${Math.floor(10 + Math.random() * 90)}`;
  }

  static async generateUniqueFrpTokenNo(
    preferredTokenNo?: string,
    recordId?: string
  ): Promise<{ tokenNo: string; isExistingRecord: boolean }> {
    await sqliteDb.init();
    const existingRows = await sqliteDb.query<{ id: string; token_no: string }>(
      'SELECT id, token_no FROM frp_records'
    );
    const [maxIdRow] = await sqliteDb.query<{ max_row_id: number }>(
      'SELECT COALESCE(MAX(rowid), 0) AS max_row_id FROM frp_records'
    );

    const usedByOther = new Set<string>();
    let existingRecordToken = '';
    let isExistingRecord = false;
    let maxSeqNum = 1000 + Math.max(0, Number(maxIdRow?.max_row_id || 0));

    for (const row of existingRows) {
      const cleanToken = (row.token_no || '').trim();
      if (recordId && row.id === recordId) {
        isExistingRecord = true;
        existingRecordToken = cleanToken;
        continue;
      }
      if (cleanToken) {
        usedByOther.add(cleanToken.toUpperCase());
        const seqMatch = cleanToken.match(/^FRP-(\d+)$/i);
        if (seqMatch) {
          const parsed = parseInt(seqMatch[1], 10);
          if (!isNaN(parsed) && parsed > maxSeqNum) {
            maxSeqNum = parsed;
          }
        }
      }
    }

    const cleanPreferred = (preferredTokenNo || '').trim();
    if (cleanPreferred && !usedByOther.has(cleanPreferred.toUpperCase())) {
      return { tokenNo: cleanPreferred, isExistingRecord };
    }

    if (isExistingRecord && existingRecordToken && !usedByOther.has(existingRecordToken.toUpperCase())) {
      return { tokenNo: existingRecordToken, isExistingRecord };
    }

    // Generate a strictly unique timestamp + random suffix token_no (never using records.length + 1)
    let candidate = this.buildTimestampFrpTokenNo();
    let guard = 0;
    while (usedByOther.has(candidate.toUpperCase()) && guard < 25) {
      guard += 1;
      candidate = `FRP-${Date.now().toString().slice(-6)}-${Math.floor(10 + Math.random() * 90)}${guard > 5 ? `-${guard}` : ''}`;
    }

    if (usedByOther.has(candidate.toUpperCase())) {
      let step = 1;
      candidate = `FRP-${maxSeqNum + step}`;
      while (usedByOther.has(candidate.toUpperCase())) {
        step += 1;
        candidate = `FRP-${maxSeqNum + step}`;
      }
    }

    return { tokenNo: candidate, isExistingRecord };
  }

  static async saveFrpRecord(record: FrpRecord, addToLedger: boolean = true): Promise<string> {
    const runTask = async (): Promise<string> => {
      await sqliteDb.init();

      const { tokenNo: initialResolvedToken, isExistingRecord } =
        await this.generateUniqueFrpTokenNo(record.tokenNo, record.id);
      let resolvedTokenNo = initialResolvedToken;

      const now = record.date || new Date().toISOString();
      // Encrypt sensitive fields before saving into SQLite
      const encAadhaar = encryptSensitiveField(record.customerAadhar);
      const encImei1 = encryptSensitiveField(record.imei1);
      const encImei2 = encryptSensitiveField(record.imei2);
      const safeSlipDriveUrl =
        record.slipDriveUrl && /^https?:\/\//i.test(record.slipDriveUrl) ? record.slipDriveUrl : '';
      const safeDocDriveUrl =
        record.docDriveUrl && /^https?:\/\//i.test(record.docDriveUrl) ? record.docDriveUrl : '';
      const safeFileUrl =
        record.fileUrl && /^https?:\/\//i.test(record.fileUrl)
          ? record.fileUrl
          : safeSlipDriveUrl || safeDocDriveUrl;
      // Keep customerPhotoUrl strictly separate from document/slip Drive URLs (never store base64 in SQLite)
      const photoToStore =
        record.customerPhotoUrl &&
        /^https?:\/\//i.test(record.customerPhotoUrl) &&
        record.customerPhotoUrl !== safeDocDriveUrl &&
        record.customerPhotoUrl !== safeSlipDriveUrl &&
        record.customerPhotoUrl !== safeFileUrl
          ? record.customerPhotoUrl
          : '';
      const encDocPhoto = photoToStore ? encryptSensitiveField(photoToStore) : '';

      const buildOps = (tokenNoToUse: string, updateExisting: boolean) => {
        const recordOp = updateExisting
          ? {
              sql: `UPDATE frp_records SET
                      token_no = ?,
                      customer_type = ?,
                      customer_name = ?,
                      customer_mobile = ?,
                      customer_aadhaar_encrypted = ?,
                      customer_address = ?,
                      id_proof_type = ?,
                      id_proof_number = ?,
                      document_photo_encrypted = ?,
                      file_url = ?,
                      slip_drive_url = ?,
                      doc_drive_url = ?,
                      sheet_url = ?,
                      drive_sync_status = ?,
                      drive_sync_error = ?,
                      drive_file_name = ?,
                      shop_name = ?,
                      shopkeeper_name = ?,
                      shopkeeper_mobile = ?,
                      mobile_brand = ?,
                      model_name = ?,
                      baseband_version = ?,
                      android_version = ?,
                      imei1_encrypted = ?,
                      imei2_encrypted = ?,
                      serial_number = ?,
                      bill_status = ?,
                      work_type = ?,
                      service_charge = ?,
                      payment_mode = ?,
                      service_status = ?,
                      technician_notes = ?,
                      declaration_accepted = ?,
                      verified_by = ?,
                      updated_at = ?
                    WHERE id = ?;`,
              params: [
                tokenNoToUse,
                record.customerType,
                record.customerName,
                record.customerMobile,
                encAadhaar,
                record.customerAddress || '',
                record.idProofType || 'Aadhaar Card',
                record.idProofNumber || '',
                encDocPhoto,
                safeFileUrl,
                safeSlipDriveUrl,
                safeDocDriveUrl,
                record.sheetUrl || '',
                record.driveSyncStatus || '',
                record.driveSyncError || '',
                record.driveFileName || '',
                record.shopName || '',
                record.shopkeeperName || '',
                record.shopkeeperMobile || '',
                record.mobileBrand,
                record.modelName,
                record.basebandVersion || '',
                record.androidVersion || '',
                encImei1,
                encImei2,
                record.serialNumber || '',
                record.billStatus,
                record.workType,
                record.charge,
                record.paymentMode,
                record.status,
                record.technicianNotes || '',
                record.declarationAccepted ? 1 : 0,
                record.verifiedBy || 'Rahul (Owner)',
                now,
                record.id
              ]
            }
          : {
              sql: `INSERT INTO frp_records (
                      id, token_no, date, customer_type, customer_name, customer_mobile,
                      customer_aadhaar_encrypted, customer_address, id_proof_type, id_proof_number,
                      document_photo_encrypted, file_url, slip_drive_url, doc_drive_url, sheet_url, drive_sync_status, drive_sync_error, drive_file_name,
                      shop_name, shopkeeper_name, shopkeeper_mobile, mobile_brand, model_name,
                      baseband_version, android_version, imei1_encrypted, imei2_encrypted,
                      serial_number, bill_status, work_type, service_charge, payment_mode,
                      service_status, technician_notes, declaration_accepted, verified_by,
                      created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    ON CONFLICT(id) DO UPDATE SET
                      token_no = excluded.token_no,
                      customer_type = excluded.customer_type,
                      customer_name = excluded.customer_name,
                      customer_mobile = excluded.customer_mobile,
                      customer_aadhaar_encrypted = excluded.customer_aadhaar_encrypted,
                      customer_address = excluded.customer_address,
                      id_proof_type = excluded.id_proof_type,
                      id_proof_number = excluded.id_proof_number,
                      document_photo_encrypted = excluded.document_photo_encrypted,
                      file_url = excluded.file_url,
                      slip_drive_url = excluded.slip_drive_url,
                      doc_drive_url = excluded.doc_drive_url,
                      sheet_url = excluded.sheet_url,
                      drive_sync_status = excluded.drive_sync_status,
                      drive_sync_error = excluded.drive_sync_error,
                      drive_file_name = excluded.drive_file_name,
                      shop_name = excluded.shop_name,
                      shopkeeper_name = excluded.shopkeeper_name,
                      shopkeeper_mobile = excluded.shopkeeper_mobile,
                      mobile_brand = excluded.mobile_brand,
                      model_name = excluded.model_name,
                      baseband_version = excluded.baseband_version,
                      android_version = excluded.android_version,
                      imei1_encrypted = excluded.imei1_encrypted,
                      imei2_encrypted = excluded.imei2_encrypted,
                      serial_number = excluded.serial_number,
                      bill_status = excluded.bill_status,
                      work_type = excluded.work_type,
                      service_charge = excluded.service_charge,
                      payment_mode = excluded.payment_mode,
                      service_status = excluded.service_status,
                      technician_notes = excluded.technician_notes,
                      declaration_accepted = excluded.declaration_accepted,
                      verified_by = excluded.verified_by,
                      updated_at = excluded.updated_at;`,
              params: [
                record.id,
                tokenNoToUse,
                now,
                record.customerType,
                record.customerName,
                record.customerMobile,
                encAadhaar,
                record.customerAddress || '',
                record.idProofType || 'Aadhaar Card',
                record.idProofNumber || '',
                encDocPhoto,
                safeFileUrl,
                safeSlipDriveUrl,
                safeDocDriveUrl,
                record.sheetUrl || '',
                record.driveSyncStatus || '',
                record.driveSyncError || '',
                record.driveFileName || '',
                record.shopName || '',
                record.shopkeeperName || '',
                record.shopkeeperMobile || '',
                record.mobileBrand,
                record.modelName,
                record.basebandVersion || '',
                record.androidVersion || '',
                encImei1,
                encImei2,
                record.serialNumber || '',
                record.billStatus,
                record.workType,
                record.charge,
                record.paymentMode,
                record.status,
                record.technicianNotes || '',
                record.declarationAccepted ? 1 : 0,
                record.verifiedBy || 'Rahul (Owner)',
                now,
                now
              ]
            };

        const ops: { sql: string; params?: any[] }[] = [recordOp];

        if (addToLedger && record.charge > 0) {
          const txId = `tx_frp_${record.id}`;
          ops.push({
            sql: `INSERT INTO sales (
                    id, invoice_number, customer_id, customer_name, customer_mobile,
                    subtotal, discount, total, payment_method, sale_date, notes,
                    warranty_expiry, frp_record_id, created_at
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                  ON CONFLICT(id) DO UPDATE SET
                    total = excluded.total,
                    payment_method = excluded.payment_method,
                    notes = excluded.notes;`,
            params: [
              txId,
              `FRP-${tokenNoToUse}`,
              record.customerMobile || record.shopkeeperMobile || '',
              record.customerType === 'other_shop'
                ? record.shopName &&
                  record.customerName &&
                  record.shopName.trim().toLowerCase() !== record.customerName.trim().toLowerCase()
                  ? `${record.shopName} (${record.customerName})`
                  : record.shopName || record.customerName
                : record.customerName,
              record.customerMobile || record.shopkeeperMobile || '',
              record.charge,
              0,
              record.charge,
              record.paymentMode,
              now,
              `Token: ${tokenNoToUse} • Model: ${record.mobileBrand} ${record.modelName}`,
              null,
              record.id,
              now
            ]
          });

          ops.push({
            sql: `INSERT INTO sale_items (
                    id, sale_id, product_id, product_name, category_id,
                    quantity, selling_price, purchase_price, subtotal, warranty_months, is_repair
                  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                  ON CONFLICT(id) DO UPDATE SET
                    selling_price = excluded.selling_price,
                    subtotal = excluded.subtotal;`,
            params: [
              `si_${txId}`,
              txId,
              'repairing_frp_service',
              `FRP/Unlock: ${record.mobileBrand} ${record.modelName} (${record.workType})`,
              'repairing',
              1,
              record.charge,
              0,
              record.charge,
              0,
              1
            ]
          });
        }

        return ops;
      };

      const maxAttempts = 3;
      let lastError: any = null;
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        try {
          await sqliteDb.transaction(buildOps(resolvedTokenNo, isExistingRecord));
          return resolvedTokenNo;
        } catch (err: any) {
          lastError = err;
          const lowerMsg = String(err?.message || err || '').toLowerCase();
          if (lowerMsg.includes('unique constraint failed') && lowerMsg.includes('token_no')) {
            const regenerated = await this.generateUniqueFrpTokenNo('', record.id);
            resolvedTokenNo =
              regenerated.tokenNo !== resolvedTokenNo
                ? regenerated.tokenNo
                : `FRP-${Date.now().toString().slice(-6)}-${Math.floor(10 + Math.random() * 90)}-${attempt + 1}`;
            continue;
          }
          throw err;
        }
      }

      throw lastError || new Error('Failed to save FRP record after token collision retries');
    };

    const next = this.frpSaveQueue.then(runTask, runTask);
    this.frpSaveQueue = next.then(() => undefined, () => undefined);
    return next;
  }

  static async deleteFrpRecord(id: string): Promise<void> {
    await sqliteDb.transaction([
      { sql: 'DELETE FROM sale_items WHERE sale_id = ? OR sale_id = ?', params: [id, `tx_frp_${id}`] },
      { sql: 'DELETE FROM sales WHERE id = ? OR id = ? OR frp_record_id = ?', params: [id, `tx_frp_${id}`, id] },
      { sql: 'DELETE FROM frp_records WHERE id = ?', params: [id] }
    ]);
  }

  // =========================================================================
  // 5. LOCALSTORAGE TO SQLITE AUTOMATIC MIGRATION
  // =========================================================================

  static async migrateFromLocalStorageIfFirstRun(): Promise<boolean> {
    await sqliteDb.init();

    // Check if migration already marked complete in SQLite app_settings
    const settings = await sqliteDb.query<any>('SELECT value FROM app_settings WHERE key = ?', ['migration_v2_completed']);
    if (settings.length > 0 && (settings[0].value === 'true' || settings[0].value === true || settings[0].value === 1 || settings[0].value === '1')) {
      return false; // Already migrated
    }

    console.log('🔄 Checking for legacy LocalStorage/IndexedDB data to migrate into SQLite shop.db...');

    try {
      let legacyCats: Category[] = [];
      let legacyProds: Product[] = [];
      let legacyTxs: Transaction[] = [];
      let legacyFrp: FrpRecord[] = [];

      // Read from localStorage
      if (typeof window !== 'undefined' && window.localStorage) {
        const catStr = window.localStorage.getItem('accessories_categories');
        const prodStr = window.localStorage.getItem('accessories_products');
        const txStr = window.localStorage.getItem('accessories_transactions');
        const frpStr = window.localStorage.getItem('accessories_frp_records');

        if (catStr) legacyCats = JSON.parse(catStr);
        if (prodStr) legacyProds = JSON.parse(prodStr);
        if (txStr) legacyTxs = JSON.parse(txStr);
        if (frpStr) legacyFrp = JSON.parse(frpStr);
      }

      // Check if we have data to migrate
      const hasLegacyData = legacyCats.length > 0 || legacyProds.length > 0 || legacyTxs.length > 0 || legacyFrp.length > 0;

      if (!hasLegacyData) {
        // Seed standard initial categories & mark complete
        for (const cat of DEFAULT_CATEGORIES) {
          await this.saveCategory(cat);
        }
        await sqliteDb.run(
          'INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
          ['migration_v2_completed', 'true', new Date().toISOString()]
        );
        return true;
      }

      console.log(`📦 Migrating ${legacyProds.length} products, ${legacyTxs.length} transactions, ${legacyFrp.length} FRP records into SQLite...`);

      // 1. Categories
      for (const c of legacyCats) {
        await this.saveCategory(c);
      }

      // 2. Products
      for (const p of legacyProds) {
        await this.saveProduct(p);
      }

      // 3. Transactions (deduplicated by ID, without modifying product stock levels)
      const seenTxIds = new Set<string>();
      for (const t of legacyTxs) {
        if (!t.id) {
          t.id = `tx_mig_${Math.random().toString(36).substring(2, 9)}`;
        } else if (seenTxIds.has(t.id)) {
          t.id = `${t.id}_dup_${Math.random().toString(36).substring(2, 6)}`;
        }
        seenTxIds.add(t.id);

        if (t.type === 'sale' || t.type === 'warranty_claim') {
          await this.recordSaleTransaction(t, undefined, false);
        } else {
          await this.recordProcurementTransaction(t, false);
        }
      }

      // 4. FRP Records
      for (const f of legacyFrp) {
        await this.saveFrpRecord(f, false);
      }

      // 5. Verify record counts
      const stats = await sqliteDb.getStats();
      console.log('✅ SQLite Migration Successful! Total records in shop.db:', stats);

      // Mark migration completed in SQLite
      await sqliteDb.run(
        'INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
        ['migration_v2_completed', 'true', new Date().toISOString()]
      );

      return true;
    } catch (err) {
      console.error('Migration from legacy storage failed:', err);
      return false;
    }
  }

  // =========================================================================
  // 6. ENCRYPTED BACKUP & RESTORE REPOSITORY
  // =========================================================================

  static async exportEncryptedDatabaseBackup(passphrase: string): Promise<string> {
    const categories = await this.getCategories();
    const products = await this.getProducts();
    const transactions = await this.getTransactions();
    const frpRecords = await this.getFrpRecords();
    const khataParties = await this.getKhataParties();
    const khataEntries = await this.getKhataEntries();
    const shopExpenses = await this.getShopExpenses();
    const gallaClosings = await this.getGallaClosings();
    const repairJobs = await this.getRepairJobs();
    const shopProfile = await this.getShopProfile();
    const stats = await sqliteDb.getStats();

    const backupObject = {
      app: 'AccessoryPro',
      version: '2.8.0',
      database: 'shop.db',
      timestamp: new Date().toISOString(),
      stats,
      categories,
      products,
      transactions,
      frpRecords,
      khataParties,
      khataEntries,
      shopExpenses,
      gallaClosings,
      repairJobs,
      shopProfile
    };

    const jsonStr = JSON.stringify(backupObject, null, 2);
    return encryptDatabasePayload(jsonStr, passphrase);
  }

  static async restoreFromEncryptedBackup(encryptedText: string, passphrase: string): Promise<boolean> {
    const decryptedJson = decryptDatabasePayload(encryptedText, passphrase);
    const backup = JSON.parse(decryptedJson);

    if (!backup || !backup.categories || !backup.products) {
      throw new Error('Invalid backup schema or missing tables');
    }

    // Save existing database state as automatic safety rollback snapshot before overwriting
    await this.exportSafeJsonBackup('Pre_Restore_Automatic_Safety_Snapshot');

    // Restore tables
    for (const c of backup.categories) {
      await this.saveCategory(c);
    }
    for (const p of backup.products) {
      await this.saveProduct(p);
    }
    if (backup.transactions) {
      const seenIds = new Set<string>();
      for (const t of backup.transactions) {
        if (!t.id) {
          t.id = `tx_rest_${Math.random().toString(36).substring(2, 9)}`;
        } else if (seenIds.has(t.id)) {
          t.id = `${t.id}_dup_${Math.random().toString(36).substring(2, 6)}`;
        }
        seenIds.add(t.id);

        if (t.type === 'sale') {
          await this.recordSaleTransaction(t, undefined, false);
        } else {
          await this.recordProcurementTransaction(t, false);
        }
      }
    }
    if (backup.frpRecords) {
      for (const f of backup.frpRecords) {
        await this.saveFrpRecord(f, false);
      }
    }
    if (Array.isArray(backup.khataParties)) {
      for (const kp of backup.khataParties) {
        await this.saveKhataParty(kp);
      }
    }
    if (Array.isArray(backup.khataEntries)) {
      for (const ke of backup.khataEntries) {
        await this.saveKhataEntry(ke);
      }
    }
    if (Array.isArray(backup.shopExpenses)) {
      for (const exp of backup.shopExpenses) {
        await this.saveShopExpense(exp);
      }
    }
    if (Array.isArray(backup.gallaClosings)) {
      for (const gc of backup.gallaClosings) {
        await this.saveGallaClosing(gc);
      }
    }
    if (Array.isArray(backup.repairJobs)) {
      for (const rj of backup.repairJobs) {
        await this.saveRepairJob(rj);
      }
    }
    if (backup.shopProfile && typeof backup.shopProfile === 'object') {
      await this.setShopProfile({ ...DEFAULT_SHOP_PROFILE, ...backup.shopProfile });
    }

    return true;
  }

  static async exportSafeJsonBackup(storeName?: string): Promise<void> {
    const categories = await this.getCategories();
    const products = await this.getProducts();
    const transactions = await this.getTransactions();
    const khataParties = await this.getKhataParties();
    const khataEntries = await this.getKhataEntries();
    const shopExpenses = await this.getShopExpenses();
    const gallaClosings = await this.getGallaClosings();
    const repairJobs = await this.getRepairJobs();
    const shopProfile = await this.getShopProfile();

    // In non-sensitive JSON export, exclude unmasked Aadhaar and full IMEI
    const safeBackupObject = {
      appName: 'AccessoryPro Desktop Manager',
      version: '2.8.0',
      storageEngine: 'SQLite (shop.db)',
      exportedAt: new Date().toISOString(),
      storeName: storeName || shopProfile.shopName || DEFAULT_SHOP_PROFILE.shopName,
      totalProducts: products.length,
      totalTransactions: transactions.length,
      categories,
      products,
      transactions,
      khataParties,
      khataEntries,
      shopExpenses,
      gallaClosings,
      repairJobs,
      shopProfile
    };

    const dataStr = 'data:text/json;charset=utf-8,' + encodeURIComponent(JSON.stringify(safeBackupObject, null, 2));
    const downloadAnchor = document.createElement('a');
    const now = new Date();
    const dateStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
    
    downloadAnchor.setAttribute('href', dataStr);
    downloadAnchor.setAttribute('download', `AccessoryPro_Safe_Backup_${dateStr}.json`);
    document.body.appendChild(downloadAnchor);
    downloadAnchor.click();
    downloadAnchor.remove();
  }

  // =========================================================================
  // 7. AUTO-BACKUP & SHOP PROFILE SETTINGS REPOSITORY
  // =========================================================================

  static async getAutoBackupConfig(): Promise<AutoBackupConfig> {
    await sqliteDb.init();
    const rows = await sqliteDb.query<any>('SELECT * FROM app_settings WHERE key = ?', ['auto_backup_config']);
    if (rows.length > 0 && rows[0].value) {
      try {
        return JSON.parse(rows[0].value);
      } catch (e) {}
    }

    return {
      frequency: 'daily',
      backupDirectory: '%APPDATA%/AccessoryPro/backups',
      retentionCount: 10
    };
  }

  static async setAutoBackupConfig(config: AutoBackupConfig): Promise<void> {
    await sqliteDb.run(
      'INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
      ['auto_backup_config', JSON.stringify(config), new Date().toISOString()]
    );
  }

  static async getShopUpiId(): Promise<string> {
    await sqliteDb.init();
    const rows = await sqliteDb.query<any>('SELECT value FROM app_settings WHERE key = ?', ['shop_upi_id']);
    return rows.length > 0 && rows[0].value ? String(rows[0].value) : '';
  }

  static async setShopUpiId(upiId: string): Promise<void> {
    const cleaned = upiId.trim();
    const now = new Date().toISOString();
    await sqliteDb.run(
      'INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
      ['shop_upi_id', cleaned, now]
    );
    try {
      const current = await this.getShopProfile();
      if (current.upiId !== cleaned) {
        const updated = { ...current, upiId: cleaned };
        await sqliteDb.run(
          'INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
          ['shop_profile', JSON.stringify(updated), now]
        );
      }
    } catch {}
  }

  static async getShopProfile(): Promise<ShopProfile> {
    await sqliteDb.init();
    const rows = await sqliteDb.query<any>('SELECT value FROM app_settings WHERE key = ?', ['shop_profile']);
    const legacyUpi = await this.getShopUpiId();
    if (rows.length > 0 && rows[0].value) {
      try {
        const parsed = JSON.parse(String(rows[0].value));
        return {
          ...DEFAULT_SHOP_PROFILE,
          ...parsed,
          address: (parsed.address || '').trim() || DEFAULT_SHOP_PROFILE.address,
          phone: (parsed.phone || '').trim() || DEFAULT_SHOP_PROFILE.phone,
          instagramHandle: (parsed.instagramHandle || '').trim() || DEFAULT_SHOP_PROFILE.instagramHandle,
          instagramUrl: (parsed.instagramUrl || '').trim() || DEFAULT_SHOP_PROFILE.instagramUrl,
          upiId: parsed.upiId || legacyUpi || ''
        };
      } catch {}
    }
    return {
      ...DEFAULT_SHOP_PROFILE,
      upiId: legacyUpi || ''
    };
  }

  static async setShopProfile(profile: ShopProfile): Promise<void> {
    const now = new Date().toISOString();
    const sanitized: ShopProfile = {
      shopName: (profile.shopName || DEFAULT_SHOP_PROFILE.shopName).trim().slice(0, 100),
      tagline: (profile.tagline || '').trim().slice(0, 140),
      address: (profile.address || '').trim().slice(0, 240),
      phone: (profile.phone || '').trim().slice(0, 40),
      gstin: (profile.gstin || '').trim().toUpperCase().slice(0, 30),
      upiId: (profile.upiId || '').trim().slice(0, 100),
      receiptFooter: (profile.receiptFooter || DEFAULT_SHOP_PROFILE.receiptFooter).trim().slice(0, 160)
    };
    await sqliteDb.transaction([
      {
        sql: 'INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
        params: ['shop_profile', JSON.stringify(sanitized), now]
      },
      {
        sql: 'INSERT INTO app_settings (key, value, updated_at) VALUES (?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at',
        params: ['shop_upi_id', sanitized.upiId, now]
      }
    ]);
  }

  // =========================================================================
  // 8. UDHAAR / KHATA BOOK REPOSITORY
  // =========================================================================

  static async getKhataParties(): Promise<KhataParty[]> {
    await sqliteDb.init();
    const rows = await sqliteDb.query<any>('SELECT * FROM khata_parties ORDER BY updated_at DESC');
    return rows.map((r) => ({
      id: r.id,
      name: r.name,
      phone: r.phone || '',
      partyType: (r.party_type || 'customer') as KhataParty['partyType'],
      shopName: r.shop_name || '',
      address: r.address || '',
      notes: r.notes || '',
      dueDate: r.due_date || '',
      createdAt: r.created_at,
      updatedAt: r.updated_at
    }));
  }

  static async saveKhataParty(party: KhataParty): Promise<void> {
    const now = party.updatedAt || new Date().toISOString();
    const createdAt = party.createdAt || now;
    await sqliteDb.run(
      `INSERT INTO khata_parties (
         id, name, phone, party_type, shop_name, address, notes, due_date, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         name = excluded.name,
         phone = excluded.phone,
         party_type = excluded.party_type,
         shop_name = excluded.shop_name,
         address = excluded.address,
         notes = excluded.notes,
         due_date = excluded.due_date,
         updated_at = excluded.updated_at;`,
      [
        party.id,
        party.name,
        party.phone || '',
        party.partyType || 'customer',
        party.shopName || '',
        party.address || '',
        party.notes || '',
        party.dueDate || '',
        createdAt,
        now
      ]
    );
  }

  static async deleteKhataParty(id: string): Promise<void> {
    await sqliteDb.transaction([
      { sql: 'DELETE FROM khata_entries WHERE party_id = ?', params: [id] },
      { sql: 'DELETE FROM khata_parties WHERE id = ?', params: [id] }
    ]);
  }

  static async getKhataEntries(): Promise<KhataEntry[]> {
    await sqliteDb.init();
    const rows = await sqliteDb.query<any>('SELECT * FROM khata_entries ORDER BY date DESC');
    return rows.map((r) => ({
      id: r.id,
      partyId: r.party_id,
      partyName: r.party_name,
      entryType: (r.entry_type === 'payment' ? 'payment' : 'udhaar') as KhataEntry['entryType'],
      amount: Number(r.amount) || 0,
      paymentMode: (r.payment_mode || 'Cash') as KhataEntry['paymentMode'],
      description: r.description || '',
      referenceTxId: r.reference_tx_id || undefined,
      date: r.date,
      recordedBy: r.recorded_by || ''
    }));
  }

  static async saveKhataEntry(entry: KhataEntry): Promise<void> {
    const now = entry.date || new Date().toISOString();
    await sqliteDb.transaction([
      {
        sql: `INSERT INTO khata_entries (
                id, party_id, party_name, entry_type, amount, payment_mode,
                description, reference_tx_id, date, recorded_by, created_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET
                party_name = excluded.party_name,
                entry_type = excluded.entry_type,
                amount = excluded.amount,
                payment_mode = excluded.payment_mode,
                description = excluded.description,
                date = excluded.date;`,
        params: [
          entry.id,
          entry.partyId,
          entry.partyName,
          entry.entryType,
          Number(entry.amount) || 0,
          entry.paymentMode || 'Cash',
          entry.description || '',
          entry.referenceTxId || '',
          now,
          entry.recordedBy || '',
          now
        ]
      },
      {
        sql: `UPDATE khata_parties SET updated_at = ? WHERE id = ?`,
        params: [new Date().toISOString(), entry.partyId]
      }
    ]);
  }

  static async deleteKhataEntry(id: string): Promise<void> {
    await sqliteDb.run('DELETE FROM khata_entries WHERE id = ?', [id]);
  }

  // =========================================================================
  // 9. SHOP EXPENSES & DAILY GALLA CLOSING REPOSITORY
  // =========================================================================

  static async getShopExpenses(): Promise<ShopExpense[]> {
    await sqliteDb.init();
    const rows = await sqliteDb.query<any>('SELECT * FROM shop_expenses ORDER BY date DESC');
    return rows.map((r) => ({
      id: r.id,
      title: r.title,
      category: r.category || 'Other',
      amount: Number(r.amount) || 0,
      paymentMode: (r.payment_mode || 'Cash') as ShopExpense['paymentMode'],
      date: r.date,
      notes: r.notes || '',
      recordedBy: r.recorded_by || ''
    }));
  }

  static async saveShopExpense(expense: ShopExpense): Promise<void> {
    const now = expense.date || new Date().toISOString();
    await sqliteDb.run(
      `INSERT INTO shop_expenses (
         id, title, category, amount, payment_mode, date, notes, recorded_by, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         title = excluded.title,
         category = excluded.category,
         amount = excluded.amount,
         payment_mode = excluded.payment_mode,
         date = excluded.date,
         notes = excluded.notes;`,
      [
        expense.id,
        expense.title,
        expense.category || 'Other',
        Number(expense.amount) || 0,
        expense.paymentMode || 'Cash',
        now,
        expense.notes || '',
        expense.recordedBy || '',
        now
      ]
    );
  }

  static async deleteShopExpense(id: string): Promise<void> {
    await sqliteDb.run('DELETE FROM shop_expenses WHERE id = ?', [id]);
  }

  static async getGallaClosings(): Promise<GallaClosing[]> {
    await sqliteDb.init();
    const rows = await sqliteDb.query<any>('SELECT * FROM galla_closings ORDER BY date_key DESC');
    return rows.map((r) => ({
      id: r.id,
      dateKey: r.date_key,
      openingCash: Number(r.opening_cash) || 0,
      cashSales: Number(r.cash_sales) || 0,
      upiSales: Number(r.upi_sales) || 0,
      creditSales: Number(r.credit_sales) || 0,
      khataCashIn: Number(r.khata_cash_in) || 0,
      khataUpiIn: Number(r.khata_upi_in) || 0,
      cashExpenses: Number(r.cash_expenses) || 0,
      upiExpenses: Number(r.upi_expenses) || 0,
      expectedCashInDrawer: Number(r.expected_cash) || 0,
      actualCashCounted: Number(r.actual_cash) || 0,
      difference: Number(r.difference) || 0,
      notes: r.notes || '',
      closedBy: r.closed_by || '',
      closedAt: r.closed_at
    }));
  }

  static async saveGallaClosing(closing: GallaClosing): Promise<void> {
    await sqliteDb.run(
      `INSERT INTO galla_closings (
         id, date_key, opening_cash, cash_sales, upi_sales, credit_sales,
         khata_cash_in, khata_upi_in, cash_expenses, upi_expenses,
         expected_cash, actual_cash, difference, notes, closed_by, closed_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(date_key) DO UPDATE SET
         id = excluded.id,
         opening_cash = excluded.opening_cash,
         cash_sales = excluded.cash_sales,
         upi_sales = excluded.upi_sales,
         credit_sales = excluded.credit_sales,
         khata_cash_in = excluded.khata_cash_in,
         khata_upi_in = excluded.khata_upi_in,
         cash_expenses = excluded.cash_expenses,
         upi_expenses = excluded.upi_expenses,
         expected_cash = excluded.expected_cash,
         actual_cash = excluded.actual_cash,
         difference = excluded.difference,
         notes = excluded.notes,
         closed_by = excluded.closed_by,
         closed_at = excluded.closed_at;`,
      [
        closing.id,
        closing.dateKey,
        Number(closing.openingCash) || 0,
        Number(closing.cashSales) || 0,
        Number(closing.upiSales) || 0,
        Number(closing.creditSales) || 0,
        Number(closing.khataCashIn) || 0,
        Number(closing.khataUpiIn) || 0,
        Number(closing.cashExpenses) || 0,
        Number(closing.upiExpenses) || 0,
        Number(closing.expectedCashInDrawer) || 0,
        Number(closing.actualCashCounted) || 0,
        Number(closing.difference) || 0,
        closing.notes || '',
        closing.closedBy || '',
        closing.closedAt || new Date().toISOString()
      ]
    );
  }

  static async deleteGallaClosing(id: string): Promise<void> {
    await sqliteDb.run('DELETE FROM galla_closings WHERE id = ?', [id]);
  }

  // =========================================================================
  // 10. MOBILE REPAIR JOB CARDS REPOSITORY
  // =========================================================================

  static async getRepairJobs(): Promise<RepairJob[]> {
    await sqliteDb.init();
    const rows = await sqliteDb.query<any>('SELECT * FROM repair_jobs ORDER BY created_at DESC');
    return rows.map((r) => {
      let accessories: string[] = [];
      let partsUsed: RepairJob['partsUsed'] = [];
      try {
        if (r.accessories_json) {
          const parsed = JSON.parse(r.accessories_json);
          if (Array.isArray(parsed)) accessories = parsed;
        }
      } catch {}
      try {
        if (r.parts_used_json) {
          const parsed = JSON.parse(r.parts_used_json);
          if (Array.isArray(parsed)) partsUsed = parsed;
        }
      } catch {}
      return {
        id: r.id,
        jobToken: r.job_token,
        customerName: r.customer_name,
        customerPhone: r.customer_phone || '',
        deviceBrand: r.device_brand || '',
        deviceModel: r.device_model || '',
        imeiOrSerial: r.imei_or_serial || '',
        passcodeNote: r.passcode_note || '',
        problemDescription: r.problem_description || '',
        accessoriesReceived: accessories,
        partsUsed,
        linkedFrpRecordId: r.linked_frp_record_id || '',
        linkedFrpTokenNo: r.linked_frp_token_no || '',
        estimatedCost: Number(r.estimated_cost) || 0,
        advancePaid: Number(r.advance_paid) || 0,
        advanceMode: (r.advance_mode || 'Cash') as RepairJob['advanceMode'],
        finalCost: Number(r.final_cost) || 0,
        status: (r.status || 'Pending') as RepairJob['status'],
        technicianName: r.technician_name || '',
        technicianNotes: r.technician_notes || '',
        expectedDeliveryDate: r.expected_delivery_date || '',
        deliveredAt: r.delivered_at || '',
        billedTransactionId: r.billed_tx_id || '',
        createdAt: r.created_at,
        updatedAt: r.updated_at
      };
    });
  }

  static async saveRepairJob(job: RepairJob): Promise<void> {
    const now = job.updatedAt || new Date().toISOString();
    const createdAt = job.createdAt || now;
    const accessoriesStr = JSON.stringify((job.accessoriesReceived || []).slice(0, 10));
    const partsStr = JSON.stringify((job.partsUsed || []).slice(0, 25));

    await sqliteDb.run(
      `INSERT INTO repair_jobs (
         id, job_token, customer_name, customer_phone, device_brand, device_model,
         imei_or_serial, passcode_note, problem_description, accessories_json,
         parts_used_json, linked_frp_record_id, linked_frp_token_no,
         estimated_cost, advance_paid, advance_mode, final_cost, status,
         technician_name, technician_notes, expected_delivery_date, delivered_at,
         billed_tx_id, created_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         customer_name = excluded.customer_name,
         customer_phone = excluded.customer_phone,
         device_brand = excluded.device_brand,
         device_model = excluded.device_model,
         imei_or_serial = excluded.imei_or_serial,
         passcode_note = excluded.passcode_note,
         problem_description = excluded.problem_description,
         accessories_json = excluded.accessories_json,
         parts_used_json = excluded.parts_used_json,
         linked_frp_record_id = excluded.linked_frp_record_id,
         linked_frp_token_no = excluded.linked_frp_token_no,
         estimated_cost = excluded.estimated_cost,
         advance_paid = excluded.advance_paid,
         advance_mode = excluded.advance_mode,
         final_cost = excluded.final_cost,
         status = excluded.status,
         technician_name = excluded.technician_name,
         technician_notes = excluded.technician_notes,
         expected_delivery_date = excluded.expected_delivery_date,
         delivered_at = excluded.delivered_at,
         billed_tx_id = excluded.billed_tx_id,
         updated_at = excluded.updated_at;`,
      [
        job.id,
        job.jobToken,
        job.customerName,
        job.customerPhone || '',
        job.deviceBrand || '',
        job.deviceModel || '',
        job.imeiOrSerial || '',
        job.passcodeNote || '',
        job.problemDescription || '',
        accessoriesStr,
        partsStr,
        job.linkedFrpRecordId || '',
        job.linkedFrpTokenNo || '',
        Number(job.estimatedCost) || 0,
        Number(job.advancePaid) || 0,
        job.advanceMode || 'Cash',
        Number(job.finalCost) || 0,
        job.status || 'Pending',
        job.technicianName || '',
        job.technicianNotes || '',
        job.expectedDeliveryDate || '',
        job.deliveredAt || '',
        job.billedTransactionId || '',
        createdAt,
        now
      ]
    );
  }

  static async deleteRepairJob(id: string): Promise<void> {
    await sqliteDb.run('DELETE FROM repair_jobs WHERE id = ?', [id]);
  }

  // =========================================================================
  // 11. LOCAL DELETED IDS TOMBSTONE REPOSITORY
  // =========================================================================

  private static async ensureDeletedIdsTable(): Promise<void> {
    await sqliteDb.run(`
      CREATE TABLE IF NOT EXISTS deleted_ids (
        id TEXT PRIMARY KEY,
        collection TEXT NOT NULL,
        doc_id TEXT NOT NULL,
        deleted_at INTEGER NOT NULL
      );
    `);
  }

  static async getDeletedIds(): Promise<{ id: string; collection: string; docId: string; deletedAt: number }[]> {
    await sqliteDb.init();
    try {
      const rows = await sqliteDb.query<any>(
        'SELECT id, collection, doc_id, deleted_at FROM deleted_ids ORDER BY deleted_at DESC'
      );
      return rows.map((r) => ({
        id: String(r.id),
        collection: String(r.collection),
        docId: String(r.doc_id),
        deletedAt: Number(r.deleted_at) || 0
      }));
    } catch {
      try {
        await this.ensureDeletedIdsTable();
      } catch {}
      return [];
    }
  }

  static async recordDeletedIds(
    items: { collection: string; docId: string; deletedAt?: number }[]
  ): Promise<void> {
    if (!items.length) return;
    await sqliteDb.init();
    const clean = items.filter((item) => item.collection && item.docId);
    if (!clean.length) return;
    const ops = clean.map((item) => {
      const compositeId = `${item.collection}:${item.docId}`;
      const ts = Number(item.deletedAt) || Date.now();
      return {
        sql: `INSERT INTO deleted_ids (id, collection, doc_id, deleted_at)
              VALUES (?, ?, ?, ?)
              ON CONFLICT(id) DO UPDATE SET
                deleted_at = MAX(deleted_ids.deleted_at, excluded.deleted_at);`,
        params: [compositeId, item.collection, item.docId, ts]
      };
    });
    try {
      await sqliteDb.transaction(ops);
    } catch {
      await this.ensureDeletedIdsTable();
      await sqliteDb.transaction(ops);
    }
  }

  static async removeDeletedIds(
    items: { collection?: string; docId: string }[]
  ): Promise<void> {
    if (!items.length) return;
    await sqliteDb.init();
    const ops = items
      .filter((item) => item.docId)
      .map((item) =>
        item.collection
          ? {
              sql: 'DELETE FROM deleted_ids WHERE id = ? OR (collection = ? AND doc_id = ?)',
              params: [`${item.collection}:${item.docId}`, item.collection, item.docId]
            }
          : {
              sql: 'DELETE FROM deleted_ids WHERE doc_id = ?',
              params: [item.docId]
            }
      );
    if (!ops.length) return;
    try {
      await sqliteDb.transaction(ops);
    } catch {}
  }
}
