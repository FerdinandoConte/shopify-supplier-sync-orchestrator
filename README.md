# 🔄 Shopify Inventory Sync — Multi-Supplier Automation

> A production-grade Node.js system that automatically synchronizes product inventory from multiple B2B wholesale suppliers into a Shopify store, enabling dropshipping operations with zero manual stock management.

**Author:** [Ferdinando Conte](https://github.com/FerdinandoConte)

---

## 📌 Overview

This project integrates with two external supplier REST APIs to fetch real-time product and stock data, applies configurable business rules, and keeps a Shopify storefront continuously up-to-date — all orchestrated via GitHub Actions on a scheduled interval.

The system was built for a **footwear reselling business** and handles the full pipeline from supplier data fetching to Shopify product creation and inventory updates, including automatic order routing to the correct supplier upon purchase.

---

## ✨ Key Features

| Feature | Description |
|---|---|
| **Multi-supplier support** | Pluggable architecture for any number of REST API suppliers |
| **Automated sync** | GitHub Actions cron job, runs every 4 hours (configurable) |
| **Smart order routing** | Automatically routes Shopify orders to the correct supplier |
| **Dynamic supplier scoring** | Selects the best supplier per SKU based on price and reliability |
| **Whitelist filtering** | Only syncs pre-approved products (configured via JSON file) |
| **Stock depth filtering** | Skips products that don't meet minimum size/quantity thresholds |
| **Flexible pricing** | Retail prices configured via a versioned JSON file in the repository |
| **Dry-run mode** | Full simulation of the pipeline without writing to Shopify |
| **Comprehensive tests** | 13 test suites covering all critical business logic |

---

## 🏗️ Architecture

```
shopify-supplier-sync-orchestrator/
├── .github/
│   └── workflows/
│       ├── sync-inventory.yml        # Scheduled product sync (every 4h)
│       └── track-orders.yml          # Order status polling
│
├── src/
│   ├── sync-orchestrator.js          # Main pipeline coordinator
│   ├── shopify-api.js                # Shopify Admin API client
│   ├── config.js                     # Centralized configuration & validation
│   │
│   ├── suppliers/
│   │   ├── base-supplier.js          # Abstract base class for all suppliers
│   │   ├── supplier-a.js             # Supplier A: paginated REST API, API key auth
│   │   └── supplier-b.js             # Supplier B: JWT auth, full product list
│   │
│   ├── orders/
│   │   ├── order-router.js           # Routes Shopify orders to correct supplier
│   │   ├── order-tracker.js          # Polls and updates order/tracking status
│   │   ├── supplier-a-order-handler.js
│   │   └── supplier-b-order-handler.js
│   │
│   ├── filtering/
│   │   ├── whitelist-filter.js       # SKU whitelist enforcement
│   │   └── stock-depth-filter.js     # Min sizes/pairs business rule
│   │
│   ├── pricing/
│   │   ├── json-loader.js            # Static pricing from JSON files
│   │   ├── price-tracker.js          # Price history and change detection
│   │   └── pricing-engine.js         # Margin and retail price calculation
│   │
│   ├── sizing/
│   │   └── size-converter.js         # EU/US/UK size normalization
│   │
│   ├── strategy/
│   │   └── dynamic-supplier-score.js # Supplier selection algorithm
│   │
│
├── tests/                            # 13 unit and integration test suites
├── data/
│   ├── pricing.json                  # Static pricing rules
│   └── whitelist.json                # Approved SKUs list
├── .env.example                      # Environment variable template
└── package.json
```

---

## 🔄 Sync Pipeline

Each execution runs the following steps in sequence:

```
1. Load Config         ──▶  Whitelist + Pricing (from JSON files)
2. Fetch Products      ──▶  Supplier A (paginated) + Supplier B (full list)
3. Whitelist Filter    ──▶  Keep only approved SKUs
4. Stock Depth Filter  ──▶  Keep only SKUs with ≥ N sizes and ≥ M pairs/size
5. Apply Pricing       ──▶  Calculate retail price per SKU
6. Supplier Scoring    ──▶  Select best supplier if SKU exists in both
7. Shopify Sync        ──▶  Create new products / update existing inventory
8. Log Summary         ──▶  Print execution report (created/updated/errors/duration)
```

---

## 🚀 Getting Started

### Prerequisites

- Node.js 18+
- A Shopify store with Admin API access
- API credentials from your wholesale supplier(s)

### 1. Clone the Repository

```bash
git clone https://github.com/FerdinandoConte/shopify-supplier-sync-orchestrator.git
cd shopify-supplier-sync-orchestrator
npm install
```

### 2. Configure Environment Variables

```bash
cp .env.example .env
# Edit .env with your credentials
```

See [Environment Variables](#-environment-variables) for a full reference.

### 3. Run a Dry-Run (Recommended First Step)

```bash
npm run sync:dry-run
```

This simulates the full pipeline — fetching, filtering, scoring — without writing anything to Shopify.

### 4. Deploy to GitHub Actions

1. Push the repository to GitHub (keep it **private** to protect your credentials)
2. Go to **Settings → Secrets and variables → Actions**
3. Add all required secrets (see below)
4. The sync workflow will run automatically every 4 hours

To trigger manually: **Actions → Inventory Sync → Run workflow**

---

## ⚙️ Environment Variables

Copy `.env.example` to `.env` and fill in your values:

```ini
# === SUPPLIER A (API Key auth) ===
SUPPLIER_A_API_KEY=your_api_key
SUPPLIER_A_BASE_URL=https://api.your-supplier-a.com/api/v1/integration

# === SUPPLIER B (JWT auth) ===
SUPPLIER_B_EMAIL=your_email@example.com
SUPPLIER_B_PASSWORD=your_password
SUPPLIER_B_TOKEN=your_jwt_token_optional
SUPPLIER_B_BASE_URL=https://api.your-supplier-b.com

# === SHOPIFY ===
SHOPIFY_STORE=your-store-name
SHOPIFY_ACCESS_TOKEN=shpat_your_token

# === BILLING (for automated order creation) ===
BILLING_COMPANY=Your Company Name
BILLING_VAT=XXXXXXXXXX
BILLING_STREET=Your Street
BILLING_CITY=Your City
BILLING_ZIP=00000
BILLING_COUNTRY=IT

# === RUNTIME ===
DRY_RUN=true
LOG_LEVEL=info
SUPPLIER_SWITCH_THRESHOLD=0.05
MIN_SIZES=4
MIN_PAIRS_PER_SIZE=4
```

---

## 🧩 Extending with a New Supplier

The supplier system is fully pluggable. To add a new supplier:

1. Create `src/suppliers/supplier-c.js` extending `BaseSupplier`
2. Implement `fetchProducts()` and `normalizeProduct()`
3. (Optional) Implement `createOrder()` and `getOrderStatus()`
4. Register it in `src/config.js` and `src/sync-orchestrator.js`

```javascript
// src/suppliers/supplier-c.js
const BaseSupplier = require('./base-supplier');

class SupplierC extends BaseSupplier {
  constructor(config) {
    super('supplier_c', config);
    // setup axios client...
  }

  async fetchProducts() {
    // fetch and return raw products from the API...
  }

  normalizeProduct(raw) {
    return {
      supplierName: this.name,
      sku: raw.sku,
      name: raw.title,
      price: raw.wholesale_price,
      variants: raw.sizes.map(s => ({
        sizeEU: s.eu,
        quantity: s.stock,
      })),
      // ...
    };
  }
}

module.exports = SupplierC;
```

---

## 🧪 Running Tests

```bash
# Run all tests
npm test

# Run individual test suites
node tests/test-supplier-a.js
node tests/test-supplier-b-order.js
node tests/test-order-router.js
node tests/test-scoring.js
node tests/test-filters.js
node tests/test-price-tracker.js
```

Test coverage includes:
- Supplier API integration (Supplier A, Supplier B)
- Whitelist and stock-depth filtering
- Dynamic supplier scoring algorithm
- Order routing and split-order logic
- Order tracking and status polling
- Price history tracking
- Security audit edge cases

---

## 📊 Business Logic Details

### Stock Depth Filter

A product is only synced to Shopify if it meets **both** thresholds:
- Minimum **4 distinct EU sizes** available
- Minimum **4 pairs** per size

Configurable via `MIN_SIZES` and `MIN_PAIRS_PER_SIZE`.

### Dynamic Supplier Scoring

When the same SKU is available from multiple suppliers, the system scores each option based on:
- Unit price (lower is better)
- Historical reliability score
- A configurable switch threshold (default 5%) to avoid unnecessary supplier changes

### Order Routing

When a Shopify order comes in, the `OrderRouter`:
1. Reads the `supplier:*` tag on each Shopify product variant
2. Groups line items by supplier
3. Places sub-orders with each relevant supplier
4. Returns a unified routing report (supports split orders across suppliers)

---

## 🔒 Security

- All credentials are stored as **GitHub Secrets** — never committed to the repository
- `.gitignore` excludes `.env` and all log files
- Dry-run mode is **enabled by default** to prevent accidental writes
- Config validation runs at startup and throws clear errors for missing credentials

---

## 🛠️ Tech Stack

| Layer | Technology |
|---|---|
| Runtime | Node.js 18+ |
| HTTP Client | Axios |
| Shopify Integration | REST Admin API v2024-10 |
| CI/CD | GitHub Actions |
| Auth patterns | API Key, Bearer JWT, OAuth2 (Google) |

---

## 📄 License

MIT — free to use and adapt with attribution.

---

## 👤 Author

**Ferdinando Conte** — [github.com/FerdinandoConte](https://github.com/FerdinandoConte)

> This project was developed with the assistance of [Claude](https://claude.ai) (Anthropic) as an AI pair-programming tool, used throughout the design, implementation, and testing phases.
