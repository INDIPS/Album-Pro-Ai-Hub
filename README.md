# Lumina Atelier — Online Photo Studio & Album Design Suite

Commercial-grade photo studio & album design software combining **one-click auto-album themes** (including Karizma Royal Smoke 5-Panel, Shahi Floral Wave, and Hand-Torn Botanical sheets), **Photoshop-level non-destructive editing**, **3D flipbook proofing**, **300 DPI print exports**, and a **live Adobe Photoshop / PSD Desktop Bridge**.

This software is configured to run smoothly and identically on **Windows (10 / 11)** and **Linux (Ubuntu, Debian, Fedora, Arch, etc.)** (as well as macOS).

---

## Requirements (Both Windows & Linux)

- **Node.js 18 or higher** (Node.js **20 LTS** or **22 LTS** recommended)
- **Modern browser** (Google Chrome, Microsoft Edge, Brave, or Firefox)
- **RAM:** 4 GB minimum (8 GB+ recommended for 500+ high-res photo uploads)

---

## Way 1: Install & Run on Windows (Windows 10 / 11)

### Step 1: Install Node.js (One-Time Setup)
1. Download the **LTS installer (.msi)** from [https://nodejs.org/](https://nodejs.org/).
2. Run the installer and click **Next** through the default options (keep **"Add to PATH"** checked).
3. Restart Command Prompt / PowerShell if it was already open.

### Step 2A: Easy One-Click Start (Recommended for Studio Staff)
1. Open the project folder in **Windows File Explorer**.
2. Double-click **`start-windows.bat`**.
3. On the first launch, it automatically installs all packages, starts the studio server on `http://localhost:3000`, and opens Lumina Atelier in your web browser.

> **Tip (Production Mode on Windows):** Run `start-windows.bat --prod` from Command Prompt / PowerShell to build and launch the optimized production bundle.

### Step 2B: Manual Terminal Start (PowerShell or Command Prompt)
```bat
:: 1. Open the project folder
cd C:\path\to\lumina-atelier

:: 2. Install dependencies (first time only)
npm install

:: 3. Start the studio (Development mode)
npm run dev
```
Open **`http://localhost:3000`** in Chrome or Edge.

**Optional — Run Optimized Production Mode on Windows:**
```bat
npm run build
npm run prod
```

---

## Way 2: Install & Run on Linux (Ubuntu / Debian / Fedora / Arch)

### Step 1: Install Node.js (One-Time Setup)
- **Ubuntu / Debian / Linux Mint:**
  ```bash
  curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
  sudo apt-get install -y nodejs
  ```
- **Fedora:**
  ```bash
  sudo dnf install -y nodejs
  ```
- **Arch / Manjaro:**
  ```bash
  sudo pacman -S nodejs npm
  ```
Verify installation:
```bash
node -v && npm -v
```

### Step 2A: Easy One-Command Start
```bash
cd /path/to/lumina-atelier
chmod +x start-linux.sh
./start-linux.sh
```
On the first launch, it automatically installs dependencies, starts the studio server on `http://localhost:3000`, and opens your default browser.

> **Tip (Production Mode on Linux):** Run `./start-linux.sh --prod` to build and launch the optimized production bundle.

### Step 2B: Manual Terminal Start
```bash
# 1. Open the project folder
cd /path/to/lumina-atelier

# 2. Install dependencies (first time only)
npm install

# 3. Start the studio (Development mode)
npm run dev
```
Open **`http://localhost:3000`** in your browser.

**Optional — Run Optimized Production Mode on Linux:**
```bash
npm run build
npm run prod
```

---

## Direct Adobe Photoshop / PSD Bridge (Windows & Linux)

Lumina Atelier exports genuine multi-layer **300 DPI `.PSD`** files and can live-sync your edits back into the canvas when you press `Ctrl+S`.

1. Inside Lumina Atelier, click the blue **Ps Photoshop** button in the top toolbar (or **Edit Photo in Adobe Photoshop (.PSD)** in the right panel).
2. Open the **Desktop Auto-Bridge** tab and click **Download lumina-ps-bridge.mjs**.
3. Run the bridge on your computer:
   - **Windows (Command Prompt / PowerShell):**
     ```bat
     node "%USERPROFILE%\Downloads\lumina-ps-bridge.mjs"
     ```
     *Auto-detects installed `Photoshop.exe` (CC 2018 – 2026) in `Program Files\Adobe\` or falls back to your Windows default `.psd` program.*
   - **Linux (Terminal):**
     ```bash
     node ~/Downloads/lumina-ps-bridge.mjs
     ```
     *Opens `.psd` files automatically using your desktop default PSD editor (`xdg-open`), GIMP, or Krita.*
   - **Custom Editor Path (Optional — e.g., Photoshop under Wine on Linux or custom Windows install):**
     - **Windows PowerShell:**
       ```powershell
       $env:PHOTOSHOP_PATH="D:\Adobe\Adobe Photoshop 2025\Photoshop.exe"; node "$env:USERPROFILE\Downloads\lumina-ps-bridge.mjs"
       ```
     - **Linux Bash:**
       ```bash
       PHOTOSHOP_PATH="/usr/bin/gimp" node ~/Downloads/lumina-ps-bridge.mjs
       ```
4. Click **Send to Photoshop** in Lumina Atelier, edit layers manually, and press **`Ctrl+S`** — the studio updates automatically!

---

## Multi-Computer Studio Network Access (LAN)

When the server starts, it prints both local and network addresses:
```text
Lumina Atelier Studio running on win32 / linux
  Local:   http://localhost:3000
  Network: http://192.168.1.50:3000
```
Other designers or clients on the same studio Wi-Fi / LAN can open the **Network** URL directly to collaborate in real time or review proofing albums.

---

## Useful Commands (Identical on Windows & Linux)

| Command | What It Does |
| :--- | :--- |
| `npm install` | Installs all required packages |
| `npm run dev` | Starts studio server on port `3000` (instant dev mode) |
| `npm run build` | Builds optimized production bundle into `dist/` |
| `npm run prod` | Runs the optimized production server on port `3000` |
| `npm run test` | Runs automated studio & PSD unit tests |
| `npm run lint` | Runs TypeScript type checks |
| `npm run clean` | Removes `dist/` build output safely on Windows & Linux |

---

## Optional Environment Variables (`.env`)

Copy `.env.example` to `.env` if you want to customize settings:

```env
PORT=3000
HOST=0.0.0.0
STUDIO_DATA_DIR=.studio-data
```

---

## Troubleshooting

- **Port 3000 is already in use:**
  - Windows PowerShell: `$env:PORT=3001; npm run dev`
  - Windows CMD: `set PORT=3001 && npm run dev`
  - Linux: `PORT=3001 npm run dev`
- **Windows SmartScreen / Firewall prompt:** Allow Node.js on **Private Networks** if you want other PCs in your photo studio to connect over LAN.
- **Linux `Permission denied` on `start-linux.sh`:** Run `chmod +x start-linux.sh` once before running `./start-linux.sh`.
- **Where are saved studio projects stored?** Projects auto-save in your browser (`IndexedDB`) and sync to the local `.studio-data/projects/` folder on the host computer.
