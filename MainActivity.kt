package com.shivaji.accessorypro

import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.text.NumberFormat
import java.util.*

// =========================================================================
// 📱 ACCESSORYPRO: HIGH-PERFORMANCE ANDROID MAINACTIVITY (KOTLIN/COMPOSE)
// Copy this file directly into your Android Studio project under:
// app/src/main/java/com/shivaji/accessorypro/MainActivity.kt
// =========================================================================

// Color Palette Definition (Cockpit Void Dark Theme)
val DarkBackground = Color(0xFF07080B)
val CardBackground = Color(0xFF171A24)
val DarkSurface = Color(0xFF0F1117)
val AccentBlue = Color(0xFF5B8DEF)
val SuccessTeal = Color(0xFF2DD4BF)
val BorderColor = Color(0xFF202533)
val WarningAmber = Color(0xFFF59E0B)
val AlertRose = Color(0xFFF43F5E)

data class Product(
    val id: String,
    val name: String,
    val sku: String,
    val categoryKey: String,
    var quantity: Int,
    val purchaseCost: Double,
    val minSellPrice: Double,
    val recommendedSellPrice: Double,
    var defectiveQuantity: Int = 0
)

data class Transaction(
    val id: String,
    val type: String, // "sale", "procurement", "warranty_claim"
    val productId: String,
    val productName: String,
    val categoryKey: String,
    val quantity: Int,
    val unitPrice: Double,
    val date: Long = System.currentTimeMillis(),
    val notes: String = "",
    val paymentMode: String = "Cash",
    val customerName: String? = null,
    val customerPhone: String? = null
)

data class Category(
    val key: String,
    val name: String,
    val gradientFrom: Color,
    val gradientTo: Color
)

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            MaterialTheme(
                colorScheme = darkColorScheme(
                    background = DarkBackground,
                    surface = CardBackground,
                    primary = AccentBlue,
                    secondary = SuccessTeal
                )
            ) {
                Surface(
                    modifier = Modifier.fillMaxSize(),
                    color = DarkBackground
                ) {
                    AccessoryProApp()
                }
            }
        }
    }
}

@Composable
fun AccessoryProApp() {
    val context = LocalContext.current
    var activeTab by remember { mutableStateOf("dashboard") }

    // Dummy Database States
    val categories = remember {
        mutableStateListOf(
            Category("charger", "Charger", Color(0xFF3B82F6), Color(0xFF1D4ED8)),
            Category("cable", "Data Cable", Color(0xFF10B981), Color(0xFF047857)),
            Category("glass", "Glass", Color(0xFF8B5CF6), Color(0xFF6D28D9)),
            Category("cover", "Back Cover", Color(0xFFF59E0B), Color(0xFFD97706)),
            Category("repair", "Repairing", Color(0xFFEC4899), Color(0xFFBE185D))
        )
    }

    val products = remember {
        mutableStateListOf(
            Product("prod_1", "GaN 65W Fast Charger", "CHG-65W", "charger", 18, 950.0, 1200.0, 1499.0),
            Product("prod_2", "USB-C Braided Cable 1.5m", "CBL-1.5M", "cable", 45, 180.0, 250.0, 349.0),
            Product("prod_3", "Premium ANC Headphone", "HPH-ANC", "charger", 4, 2800.0, 3500.0, 4299.0),
            Product("prod_4", "iPhone 15 Liquid Silicone Case", "COV-IP15", "cover", 22, 120.0, 199.0, 299.0)
        )
    }

    val transactions = remember {
        mutableStateListOf(
            Transaction("tx_1", "procurement", "prod_1", "GaN 65W Fast Charger", "charger", 20, 950.0),
            Transaction("tx_2", "sale", "prod_1", "GaN 65W Fast Charger", "charger", 2, 1499.0, notes = "Walk-in sale"),
            Transaction("tx_3", "sale", "prod_2", "USB-C Braided Cable 1.5m", "cable", 5, 349.0, notes = "Direct cash payment")
        )
    }

    Scaffold(
        bottomBar = {
            NavigationBar(
                containerColor = DarkSurface,
                modifier = Modifier.border(1.dp, BorderColor, RoundedCornerShape(16.dp, 16.dp, 0.dp, 0.dp))
            ) {
                NavigationBarItem(
                    selected = activeTab == "dashboard",
                    onClick = { activeTab = "dashboard" },
                    icon = { Icon(Icons.Default.Home, contentDescription = "Dashboard") },
                    label = { Text("Dashboard", fontSize = 10.sp) },
                    colors = NavigationBarItemDefaults.colors(
                        selectedIconColor = AccentBlue,
                        selectedTextColor = AccentBlue,
                        unselectedIconColor = Color.Gray,
                        unselectedTextColor = Color.Gray,
                        indicatorColor = AccentBlue.copy(alpha = 0.15f)
                    )
                )
                NavigationBarItem(
                    selected = activeTab == "inventory",
                    onClick = { activeTab = "inventory" },
                    icon = { Icon(Icons.Default.List, contentDescription = "Inventory") },
                    label = { Text("Inventory", fontSize = 10.sp) },
                    colors = NavigationBarItemDefaults.colors(
                        selectedIconColor = AccentBlue,
                        selectedTextColor = AccentBlue,
                        unselectedIconColor = Color.Gray,
                        unselectedTextColor = Color.Gray,
                        indicatorColor = AccentBlue.copy(alpha = 0.15f)
                    )
                )
                NavigationBarItem(
                    selected = activeTab == "history",
                    onClick = { activeTab = "history" },
                    icon = { Icon(Icons.Default.Refresh, contentDescription = "Ledger") },
                    label = { Text("Ledger", fontSize = 10.sp) },
                    colors = NavigationBarItemDefaults.colors(
                        selectedIconColor = AccentBlue,
                        selectedTextColor = AccentBlue,
                        unselectedIconColor = Color.Gray,
                        unselectedTextColor = Color.Gray,
                        indicatorColor = AccentBlue.copy(alpha = 0.15f)
                    )
                )
            }
        },
        containerColor = DarkBackground
    ) { innerPadding ->
        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(innerPadding)
                .padding(16.dp)
        ) {
            // Simulated Android App Status Bar / Title Block
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .padding(bottom = 16.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Column {
                    Text(
                        text = "ACCESSORYPRO",
                        fontSize = 18.sp,
                        fontWeight = FontWeight.Black,
                        color = Color.White,
                        fontFamily = FontFamily.SansSerif
                    )
                    Text(
                        text = "Stock Cockpit Native v1.0",
                        fontSize = 9.sp,
                        color = Color.Gray,
                        fontWeight = FontWeight.Bold
                    )
                }

                Row(
                    modifier = Modifier
                        .background(CardBackground, RoundedCornerShape(12.dp))
                        .border(1.dp, BorderColor, RoundedCornerShape(12.dp))
                        .padding(horizontal = 10.dp, vertical = 6.dp),
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Box(
                        modifier = Modifier
                            .size(6.dp)
                            .background(SuccessTeal, RoundedCornerShape(50))
                    )
                    Spacer(modifier = Modifier.width(6.dp))
                    Text(
                        text = "OFFLINE OK",
                        fontSize = 8.sp,
                        color = Color.White,
                        fontWeight = FontWeight.Bold,
                        fontFamily = FontFamily.Monospace
                    )
                }
            }

            when (activeTab) {
                "dashboard" -> DashboardScreen(products, transactions, categories) { tx ->
                    transactions.add(0, tx)
                    // Update Stock Qty
                    products.find { p -> p.id == tx.productId }?.let { p ->
                        if (tx.type == "sale") {
                            p.quantity = (p.quantity - tx.quantity).coerceAtLeast(0)
                        } else {
                            p.quantity += tx.quantity
                        }
                    }
                    Toast.makeText(context, "Sale recorded! (बिक्री दर्ज हुई)", Toast.LENGTH_SHORT).show()
                }
                "inventory" -> InventoryScreen(products, categories) { newProduct ->
                    products.add(0, newProduct)
                    Toast.makeText(context, "Product added successfully!", Toast.LENGTH_SHORT).show()
                }
                "history" -> LedgerScreen(transactions, products) { txId ->
                    val txToDelete = transactions.find { it.id == txId }
                    if (txToDelete != null) {
                        transactions.remove(txToDelete)
                        // Reverse Stock
                        products.find { it.id == txToDelete.productId }?.let { p ->
                            if (txToDelete.type == "sale") {
                                p.quantity += txToDelete.quantity
                            } else if (txToDelete.type == "procurement") {
                                p.quantity = (p.quantity - txToDelete.quantity).coerceAtLeast(0)
                            }
                        }
                        Toast.makeText(context, "Transaction deleted & stock reverted!", Toast.LENGTH_SHORT).show()
                    }
                }
            }
        }
    }
}

@Composable
fun DashboardScreen(
    products: List<Product>,
    transactions: List<Transaction>,
    categories: List<Category>,
    onProcessSale: (Transaction) -> Unit
) {
    var timeframe by remember { mutableStateOf("all") }

    // Filtered transactions for KPIs
    val filteredTxs = remember(transactions, timeframe) {
        val now = System.currentTimeMillis()
        val daysLimit = when (timeframe) {
            "1m" -> 30
            "3m" -> 90
            "6m" -> 180
            "1y" -> 365
            else -> Int.MAX_VALUE
        }
        if (daysLimit == Int.MAX_VALUE) {
            transactions
        } else {
            transactions.filter { (now - it.date) <= (daysLimit * 24L * 60L * 60L * 1000L) }
        }
    }

    val format = NumberFormat.getCurrencyInstance(Locale("en", "IN")).apply {
        maximumFractionDigits = 0
    }

    // Dynamic calculations
    val revenue = filteredTxs.filter { it.type == "sale" }.sumOf { it.quantity * it.unitPrice }
    val profit = filteredTxs.filter { it.type == "sale" }.sumOf { tx ->
        val prod = products.find { it.id == tx.productId }
        val purchaseCost = prod?.purchaseCost ?: (tx.unitPrice * 0.65)
        (tx.unitPrice - purchaseCost) * tx.quantity
    }
    val valuation = products.sumOf { it.quantity * it.purchaseCost }
    val lowStockCount = products.filter { it.quantity < 5 }.size

    LazyColumn(modifier = Modifier.fillMaxSize()) {
        item {
            // Timeframe Selector Row
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .background(CardBackground, RoundedCornerShape(12.dp))
                    .border(1.dp, BorderColor, RoundedCornerShape(12.dp))
                    .padding(6.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = "Stats Filter (अवधि):",
                    fontSize = 10.sp,
                    color = Color.Gray,
                    modifier = Modifier.padding(start = 8.dp)
                )

                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    listOf("1m", "3m", "6m", "1y", "all").forEach { tf ->
                        val isSelected = timeframe == tf
                        Box(
                            modifier = Modifier
                                .background(
                                    if (isSelected) AccentBlue else Color.Transparent,
                                    RoundedCornerShape(8.dp)
                                )
                                .clickable { timeframe = tf }
                                .padding(horizontal = 8.dp, vertical = 4.dp)
                        ) {
                            Text(
                                text = tf.uppercase(Locale.ROOT),
                                color = if (isSelected) Color.Black else Color.Gray,
                                fontSize = 9.sp,
                                fontWeight = FontWeight.Bold
                            )
                        }
                    }
                }
            }

            Spacer(modifier = Modifier.height(12.dp))

            // 2x2 Grid of Dashboard Statistics Cards
            Row(modifier = Modifier.fillMaxWidth()) {
                Box(modifier = Modifier.weight(1f).padding(end = 4.dp)) {
                    KpiCard("Revenue", format.format(revenue), SuccessTeal, "POS Active")
                }
                Box(modifier = Modifier.weight(1f).padding(start = 4.dp)) {
                    KpiCard("Net Profit", format.format(profit), AccentBlue, "Margin: ${if (revenue > 0) ((profit / revenue) * 100).toInt() else 0}%")
                }
            }

            Spacer(modifier = Modifier.height(8.dp))

            Row(modifier = Modifier.fillMaxWidth()) {
                Box(modifier = Modifier.weight(1f).padding(end = 4.dp)) {
                    KpiCard("Asset Valuation", format.format(valuation), Color.Magenta, "${products.sumOf { it.quantity }} items")
                }
                Box(modifier = Modifier.weight(1f).padding(start = 4.dp)) {
                    KpiCard(
                        "Stock Deficits",
                        "$lowStockCount Items",
                        if (lowStockCount > 0) WarningAmber else SuccessTeal,
                        if (lowStockCount > 0) "⚠️ Low Stock alert" else "Healthy Stock"
                    )
                }
            }

            Spacer(modifier = Modifier.height(20.dp))

            // Quick Sales Terminal Layout Inside Compose Screen
            Text(
                text = "⚡ QUICK SALES TERMINAL (बिक्री दर्ज करें)",
                fontSize = 11.sp,
                fontWeight = FontWeight.Bold,
                color = AccentBlue,
                fontFamily = FontFamily.Monospace
            )

            Spacer(modifier = Modifier.height(8.dp))

            QuickSalesTerminal(products, categories, onProcessSale)
        }
    }
}

@Composable
fun KpiCard(title: String, value: String, color: Color, footer: String) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(CardBackground, RoundedCornerShape(16.dp))
            .border(1.dp, BorderColor, RoundedCornerShape(16.dp))
            .padding(12.dp)
    ) {
        Text(text = title, fontSize = 9.sp, color = Color.Gray, fontWeight = FontWeight.Bold)
        Spacer(modifier = Modifier.height(4.dp))
        Text(text = value, fontSize = 16.sp, fontWeight = FontWeight.Bold, color = Color.White)
        Spacer(modifier = Modifier.height(8.dp))
        Text(text = footer, fontSize = 8.sp, color = color, fontWeight = FontWeight.Bold)
    }
}

@Composable
fun QuickSalesTerminal(
    products: List<Product>,
    categories: List<Category>,
    onProcessSale: (Transaction) -> Unit
) {
    var selectedCategory by remember { mutableStateOf(categories.firstOrNull()?.key ?: "") }
    var selectedProductId by remember { mutableStateOf("") }
    var saleQty by remember { mutableStateOf("1") }
    var salePriceInput by remember { mutableStateOf("") }
    var customerName by remember { mutableStateOf("") }
    var customerPhone by remember { mutableStateOf("") }

    val categoryProducts = products.filter { it.categoryKey == selectedCategory }
    val currentProduct = products.find { it.id == selectedProductId }

    LaunchedEffect(currentProduct) {
        currentProduct?.let {
            salePriceInput = it.recommendedSellPrice.toInt().toString()
        }
    }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(CardBackground, RoundedCornerShape(16.dp))
            .border(1.dp, BorderColor, RoundedCornerShape(16.dp))
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(10.dp)
    ) {
        // Step 1: Category Selection Chips
        Text(text = "1. Select Category", fontSize = 9.sp, color = Color.Gray, fontWeight = FontWeight.Bold)
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(6.dp)
        ) {
            categories.take(4).forEach { cat ->
                val isActive = selectedCategory == cat.key
                Box(
                    modifier = Modifier
                        .background(
                            if (isActive) cat.gradientFrom else Color.Transparent,
                            RoundedCornerShape(8.dp)
                        )
                        .border(1.dp, if (isActive) Color.Transparent else BorderColor, RoundedCornerShape(8.dp))
                        .clickable {
                            selectedCategory = cat.key
                            selectedProductId = ""
                        }
                        .padding(horizontal = 8.dp, vertical = 6.dp)
                ) {
                    Text(
                        text = cat.name,
                        color = if (isActive) Color.Black else Color.White,
                        fontSize = 10.sp,
                        fontWeight = FontWeight.Bold
                    )
                }
            }
        }

        // Step 2: Choose Product
        if (categoryProducts.isNotEmpty()) {
            Text(text = "2. Select Product", fontSize = 9.sp, color = Color.Gray, fontWeight = FontWeight.Bold)
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(6.dp)
            ) {
                categoryProducts.forEach { prod ->
                    val isActive = selectedProductId == prod.id
                    Box(
                        modifier = Modifier
                            .background(
                                if (isActive) AccentBlue.copy(alpha = 0.2f) else DarkSurface,
                                RoundedCornerShape(8.dp)
                            )
                            .border(1.dp, if (isActive) AccentBlue else BorderColor, RoundedCornerShape(8.dp))
                            .clickable { selectedProductId = prod.id }
                            .padding(horizontal = 10.dp, vertical = 8.dp)
                    ) {
                        Text(
                            text = "${prod.name} (${prod.quantity} Left)",
                            color = if (isActive) AccentBlue else Color.White,
                            fontSize = 10.sp
                        )
                    }
                }
            }
        }

        if (currentProduct != null) {
            // Price Input & Quantity Inputs
            Row(modifier = Modifier.fillMaxWidth()) {
                OutlinedTextField(
                    value = saleQty,
                    onValueChange = { saleQty = it },
                    label = { Text("Qty (मात्रा)", fontSize = 10.sp) },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    modifier = Modifier.weight(1f).padding(end = 4.dp),
                    colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = AccentBlue)
                )
                OutlinedTextField(
                    value = salePriceInput,
                    onValueChange = { salePriceInput = it },
                    label = { Text("Sale Price (₹)", fontSize = 10.sp) },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    modifier = Modifier.weight(1f).padding(start = 4.dp),
                    colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = AccentBlue)
                )
            }

            // Customer Info
            OutlinedTextField(
                value = customerName,
                onValueChange = { customerName = it },
                label = { Text("Customer Name (ग्राहक नाम)", fontSize = 10.sp) },
                modifier = Modifier.fillMaxWidth(),
                colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = AccentBlue)
            )

            OutlinedTextField(
                value = customerPhone,
                onValueChange = { customerPhone = it },
                label = { Text("Customer Mobile (व्हाट्सप्प नंबर)", fontSize = 10.sp) },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Phone),
                modifier = Modifier.fillMaxWidth(),
                colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = AccentBlue)
            )

            Button(
                onClick = {
                    val qty = saleQty.toIntOrNull() ?: 1
                    val price = salePriceInput.toDoubleOrNull() ?: currentProduct.recommendedSellPrice
                    val newTx = Transaction(
                        id = "TX-${System.currentTimeMillis().toString().takeLast(5)}",
                        type = "sale",
                        productId = currentProduct.id,
                        productName = currentProduct.name,
                        categoryKey = currentProduct.categoryKey,
                        quantity = qty,
                        unitPrice = price,
                        customerName = customerName.ifBlank { "Valued Customer" },
                        customerPhone = customerPhone.ifBlank { null }
                    )
                    onProcessSale(newTx)
                },
                modifier = Modifier.fillMaxWidth(),
                colors = ButtonDefaults.buttonColors(containerColor = SuccessTeal, contentColor = Color.Black),
                shape = RoundedCornerShape(12.dp)
            ) {
                Text(text = "RECORD POS SALE (₹ ${((saleQty.toIntOrNull() ?: 1) * (salePriceInput.toDoubleOrNull() ?: 0.0)).toInt()})", fontWeight = FontWeight.Bold)
            }
        }
    }
}

@Composable
fun LedgerScreen(
    transactions: List<Transaction>,
    products: List<Product>,
    onDeleteTx: (String) -> Unit
) {
    Text(
        text = "Ledger History (लेनदेन इतिहास)",
        fontSize = 11.sp,
        fontWeight = FontWeight.Bold,
        color = AccentBlue,
        fontFamily = FontFamily.Monospace,
        modifier = Modifier.padding(vertical = 4.dp)
    )

    LazyColumn(
        modifier = Modifier.fillMaxSize(),
        verticalArrangement = Arrangement.spacedBy(8.dp)
    ) {
        if (transactions.isEmpty()) {
            item {
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(24.dp),
                    contentAlignment = Alignment.Center
                ) {
                    Text(text = "No transactions found (कोई लेनदेन उपलब्ध नहीं है)", color = Color.Gray, fontSize = 11.sp)
                }
            }
        } else {
            items(transactions) { tx ->
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(CardBackground, RoundedCornerShape(12.dp))
                        .border(1.dp, BorderColor, RoundedCornerShape(12.dp))
                        .padding(12.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            text = tx.productName,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            color = Color.White,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis
                        )
                        Spacer(modifier = Modifier.height(2.dp))
                        Row(verticalAlignment = Alignment.CenterVertically) {
                            Box(
                                modifier = Modifier
                                    .background(
                                        if (tx.type == "sale") SuccessTeal.copy(alpha = 0.15f) else AccentBlue.copy(alpha = 0.15f),
                                        RoundedCornerShape(4.dp)
                                    )
                                    .padding(horizontal = 4.dp, vertical = 2.dp)
                            ) {
                                Text(
                                    text = tx.type.uppercase(Locale.ROOT),
                                    fontSize = 7.sp,
                                    color = if (tx.type == "sale") SuccessTeal else AccentBlue,
                                    fontWeight = FontWeight.Bold
                                )
                            }
                            Spacer(modifier = Modifier.width(6.dp))
                            Text(text = "${tx.quantity} units", fontSize = 8.sp, color = Color.Gray)
                        }
                    }

                    Row(verticalAlignment = Alignment.CenterVertically) {
                        Column(
                            horizontalAlignment = Alignment.End,
                            modifier = Modifier.padding(end = 8.dp)
                        ) {
                            Text(
                                text = "${if (tx.type == "sale") "+" else "-"} ₹${(tx.quantity * tx.unitPrice).toInt()}",
                                fontSize = 11.sp,
                                fontWeight = FontWeight.Bold,
                                color = if (tx.type == "sale") SuccessTeal else Color.LightGray
                            )
                            Text(text = "@ ₹${tx.unitPrice.toInt()}", fontSize = 8.sp, color = Color.Gray)
                        }

                        IconButton(
                            onClick = { onDeleteTx(tx.id) },
                            modifier = Modifier.size(24.dp)
                        ) {
                            Icon(
                                imageVector = Icons.Default.Delete,
                                contentDescription = "Delete",
                                tint = AlertRose,
                                modifier = Modifier.size(16.dp)
                            )
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun InventoryScreen(
    products: List<Product>,
    categories: List<Category>,
    onAddProduct: (Product) -> Unit
) {
    var name by remember { mutableStateOf("") }
    var purchaseCost by remember { mutableStateOf("") }
    var sellPrice by remember { mutableStateOf("") }
    var qty by remember { mutableStateOf("") }
    var selectedCategory by remember { mutableStateOf(categories.firstOrNull()?.key ?: "") }

    Column(modifier = Modifier.fillMaxSize(), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text(
            text = "➕ ADD PRODUCT (नया स्टॉक जोड़ें)",
            fontSize = 11.sp,
            fontWeight = FontWeight.Bold,
            color = AccentBlue,
            fontFamily = FontFamily.Monospace
        )

        Column(
            modifier = Modifier
                .fillMaxWidth()
                .background(CardBackground, RoundedCornerShape(16.dp))
                .border(1.dp, BorderColor, RoundedCornerShape(16.dp))
                .padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            OutlinedTextField(
                value = name,
                onValueChange = { name = it },
                label = { Text("Product Name (नाम)", fontSize = 10.sp) },
                modifier = Modifier.fillMaxWidth(),
                colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = AccentBlue)
            )

            Row(modifier = Modifier.fillMaxWidth()) {
                OutlinedTextField(
                    value = purchaseCost,
                    onValueChange = { purchaseCost = it },
                    label = { Text("Cost Price (खरीद मूल्य)", fontSize = 10.sp) },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    modifier = Modifier.weight(1f).padding(end = 4.dp),
                    colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = AccentBlue)
                )

                OutlinedTextField(
                    value = sellPrice,
                    onValueChange = { sellPrice = it },
                    label = { Text("Sell Price (बेचने का दाम)", fontSize = 10.sp) },
                    keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                    modifier = Modifier.weight(1f).padding(start = 4.dp),
                    colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = AccentBlue)
                )
            }

            OutlinedTextField(
                value = qty,
                onValueChange = { qty = it },
                label = { Text("Initial Stock Qty (शुरुआती स्टॉक मात्रा)", fontSize = 10.sp) },
                keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                modifier = Modifier.fillMaxWidth(),
                colors = OutlinedTextFieldDefaults.colors(focusedBorderColor = AccentBlue)
            )

            Button(
                onClick = {
                    if (name.isNotBlank()) {
                        val pCost = purchaseCost.toDoubleOrNull() ?: 0.0
                        val sPrice = sellPrice.toDoubleOrNull() ?: 0.0
                        val stockQty = qty.toIntOrNull() ?: 0

                        onAddProduct(
                            Product(
                                id = "prod_${System.currentTimeMillis()}",
                                name = name,
                                sku = "SKU-${System.currentTimeMillis().toString().takeLast(4)}",
                                categoryKey = selectedCategory,
                                quantity = stockQty,
                                purchaseCost = pCost,
                                minSellPrice = sPrice * 0.8,
                                recommendedSellPrice = sPrice
                            )
                        )

                        // Reset Fields
                        name = ""
                        purchaseCost = ""
                        sellPrice = ""
                        qty = ""
                    }
                },
                modifier = Modifier.fillMaxWidth(),
                colors = ButtonDefaults.buttonColors(containerColor = AccentBlue, contentColor = Color.Black),
                shape = RoundedCornerShape(12.dp)
            ) {
                Text(text = "SAVE PRODUCT TO STOCK", fontWeight = FontWeight.Bold)
            }
        }

        Spacer(modifier = Modifier.height(10.dp))

        Text(
            text = "📦 CURRENT STOCK LIST",
            fontSize = 11.sp,
            fontWeight = FontWeight.Bold,
            color = AccentBlue,
            fontFamily = FontFamily.Monospace
        )

        LazyColumn(
            modifier = Modifier.weight(1.f),
            verticalArrangement = Arrangement.spacedBy(8.dp)
        ) {
            items(products) { prod ->
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(CardBackground, RoundedCornerShape(12.dp))
                        .border(1.dp, BorderColor, RoundedCornerShape(12.dp))
                        .padding(12.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column {
                        Text(text = prod.name, fontSize = 11.sp, fontWeight = FontWeight.Bold, color = Color.White)
                        Spacer(modifier = Modifier.height(2.dp))
                        Text(text = "Cost: ₹${prod.purchaseCost.toInt()} | Sell: ₹${prod.recommendedSellPrice.toInt()}", fontSize = 8.sp, color = Color.Gray)
                    }

                    Box(
                        modifier = Modifier
                            .background(
                                if (prod.quantity < 5) AlertRose.copy(alpha = 0.15f) else SuccessTeal.copy(alpha = 0.15f),
                                RoundedCornerShape(8.dp)
                            )
                            .padding(horizontal = 8.dp, vertical = 4.dp)
                    ) {
                        Text(
                            text = "${prod.quantity} Left",
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Bold,
                            color = if (prod.quantity < 5) AlertRose else SuccessTeal
                        )
                    }
                }
            }
        }
    }
}
