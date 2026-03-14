require('dotenv').config();

const config = {
  // === FORNITORI ===
  suppliers: {
    supplier_a: {
      name: 'Supplier A',
      enabled: true,
      baseUrl: process.env.SUPPLIER_A_BASE_URL || 'https://api.supplier-a-api.example.com/api/v1/integration',
      apiKey: process.env.SUPPLIER_A_API_KEY,
      timeout: 30000,
      // Pagination: max 1000 products per page
      pageSize: 1000,
    },
    supplier_b: {
      name: 'Supplier B',
      enabled: true,
      baseUrl: process.env.SUPPLIER_B_BASE_URL || 'https://api.b2b.supplier-b-api.example.com',
      email: process.env.SUPPLIER_B_EMAIL,
      password: process.env.SUPPLIER_B_PASSWORD,
      token: process.env.SUPPLIER_B_TOKEN, // fallback statico (opzionale)
      timeout: 60000,
    },
  },

  // === SHOPIFY ===
  shopify: {
    store: process.env.SHOPIFY_STORE || 'your-store',
    accessToken: process.env.SHOPIFY_ACCESS_TOKEN,
    apiVersion: '2024-10',
    get baseUrl() {
      return `https://${this.store}.myshopify.com/admin/api/${this.apiVersion}`;
    },
    timeout: 15000,
  },



  // === BILLING (for automated order creation) ===
  billing: {
    companyName: process.env.BILLING_COMPANY || 'Your Company Name',
    fullName: process.env.BILLING_NAME || 'Your Company Name',
    vatId: process.env.BILLING_VAT || 'IT00000000000',
    street: process.env.BILLING_STREET || 'Your Street Address',
    city: process.env.BILLING_CITY || 'Your City',
    zipCode: process.env.BILLING_ZIP || '00000',
    country: process.env.BILLING_COUNTRY || 'IT',
  },

  // === BUSINESS RULES ===
  rules: {
    // Supplier switch threshold: 5%
    supplierSwitchThreshold: parseFloat(process.env.SUPPLIER_SWITCH_THRESHOLD || '0.05'),
    // Minimum stock: 4 sizes with 4 pairs each
    minSizes: parseInt(process.env.MIN_SIZES || '4', 10),
    minPairsPerSize: parseInt(process.env.MIN_PAIRS_PER_SIZE || '4', 10),
    // EU sizes only on Shopify
    sizeFormat: 'EU',
    // Same price across all sizes
    samePriceAllSizes: true,
  },

  // === RUNTIME ===
  dryRun: process.env.DRY_RUN === 'true',
  logLevel: process.env.LOG_LEVEL || 'info',
};

/**
 * Validates that all required configuration values are present.
 * @returns {{ valid: boolean, errors: string[] }}
 */
function validateConfig() {
  const errors = [];

  // Supplier A
  if (config.suppliers.supplier_a.enabled && !config.suppliers.supplier_a.apiKey) {
    errors.push('SUPPLIER_A_API_KEY is missing');
  }

  // Supplier B
  if (config.suppliers.supplier_b.enabled && !config.suppliers.supplier_b.email) {
    errors.push('SUPPLIER_B_EMAIL is missing');
  }
  if (config.suppliers.supplier_b.enabled && !config.suppliers.supplier_b.password) {
    errors.push('SUPPLIER_B_PASSWORD is missing');
  }

  // Shopify
  if (!config.shopify.accessToken) {
    errors.push('SHOPIFY_ACCESS_TOKEN is missing');
  }

  return {
    valid: errors.length === 0,
    errors,
  };
}

module.exports = { config, validateConfig };
