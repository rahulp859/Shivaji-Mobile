<div align="center">
<img width="1200" height="475" alt="GHBanner" src="https://ai.google.dev/static/site-assets/images/share-ais-513315318.png" />
</div>

# Shivaji Mobile Accessories Stock Manager & POS

Desktop Cockpit Application for Mobile Accessories Stock Management, POS Terminal, and Secure FRP Register with Native SQLite Database (`shop.db`).

---

## 🚀 Quick Start in Visual Studio Code (VS Code)

### 1. Requirements
* **Node.js**: v18 or v20+ installed ([Download Node.js LTS](https://nodejs.org))
* **OS**: Windows 10 / 11 (or macOS / Linux)

---

### 2. Installation
Open the project folder in VS Code terminal (`Ctrl + \``) and run:

```bash
npm install
```

---

### 3. Development Mode

To test in browser:
```bash
npm run dev
```

To test in **Electron Desktop Window**:
```bash
npm run electron:dev
```

---

### 4. Build Standalone Windows Installer (.exe)

To generate the **Windows Setup Installer (`.exe`)** and **Portable Executable**:

```bash
npm run electron:build
```

📁 **Generated Output:**
After the build finishes, look inside the **`dist-electron/`** folder:
* `Shivaji Mobile Accessories Setup 1.0.0.exe` (Full NSIS Installer with Desktop & Start Menu Shortcut)
* `Shivaji Mobile Accessories 1.0.0.exe` (Portable Standalone Executable)

---

## 🛡️ SQLite Database Location on Windows
When installed and opened, the application automatically initializes and maintains your local database at:
```text
C:\Users\<Your_Username>\AppData\Roaming\AccessoryPro\data\shop.db
```
* **Daily Auto-Backups**: Stored at `%APPDATA%\AccessoryPro\backups\`
* **Zero Cloud Dependency**: Works 100% offline with instant load times.

