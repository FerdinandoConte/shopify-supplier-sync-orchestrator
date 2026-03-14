/**
 * BaseSupplier — Classe astratta per tutti i fornitori.
 * 
 * Ogni fornitore (JKN, Turum, ecc.) deve estendere questa classe
 * e implementare i metodi astratti. Questo garantisce un'interfaccia
 * uniforme per l'orchestratore di sync e il router ordini.
 * 
 * Struttura prodotto normalizzato:
 * {
 *   supplierName: 'supplier_a',
 *   supplierProductId: 'uuid',       // ID univoco del prodotto nel fornitore
 *   sku: 'FZ5808-015',               // SKU standard
 *   name: 'Nike Air Max 1',
 *   brand: 'Nike',
 *   gender: 'MEN' | 'WOMEN' | 'UNISEX',
 *   category: 'Running Shoes',
 *   imageUrl: 'https://...',
 *   price: 60.00,                     // Prezzo fornitore EUR
 *   currency: 'EUR',
 *   totalStock: 45,
 *   variants: [{
 *     supplierVariantId: 'uuid',      // ID per creare ordini
 *     sizeEU: '42',
 *     sizeUS: '8.5',
 *     quantity: 5,                    // Paia disponibili
 *     ean: '1234567890123',           // EAN (se disponibile)
 *   }],
 * }
 */
class BaseSupplier {
    /**
     * @param {string} name - Nome identificativo del fornitore (es: 'supplier_a', 'supplier_b')
     * @param {object} supplierConfig - Config specifica del fornitore da config.js
     */
    constructor(name, supplierConfig) {
        if (new.target === BaseSupplier) {
            throw new Error('BaseSupplier è una classe astratta. Usa SupplierA o SupplierB.');
        }
        this.name = name;
        this.config = supplierConfig;
    }

    /**
     * Recupera tutti i prodotti dal fornitore e li normalizza.
     * @returns {Promise<Array>} Lista di prodotti normalizzati
     */
    async fetchProducts() {
        throw new Error(`${this.name}: fetchProducts() non implementato`);
    }

    /**
     * Normalizza un singolo prodotto dal formato fornitore a quello standard.
     * @param {object} rawProduct - Prodotto nel formato originale del fornitore
     * @returns {object} Prodotto normalizzato
     */
    normalizeProduct(_rawProduct) {
        throw new Error(`${this.name}: normalizeProduct() non implementato`);
    }

    /**
     * Crea un ordine presso il fornitore (dropshipping).
     * @param {object} orderData - Dati ordine
     * @param {object} orderData.shippingAddress - Indirizzo spedizione cliente
     * @param {string} orderData.shippingAddress.fullName
     * @param {string} orderData.shippingAddress.street
     * @param {string} orderData.shippingAddress.city
     * @param {string} orderData.shippingAddress.zipCode
     * @param {string} orderData.shippingAddress.country - ISO 3166-1 alpha-2
     * @param {string} orderData.shippingAddress.email
     * @param {string} [orderData.shippingAddress.phone]
     * @param {Array<{supplierVariantId: string, quantity: number}>} orderData.items
     * @param {string} [orderData.shopifyOrderId] - Riferimento ordine Shopify
     * @returns {Promise<{orderId: string, status: string}>}
     */
    async createOrder(_orderData) {
        throw new Error(`${this.name}: createOrder() non implementato`);
    }

    /**
     * Controlla lo stato di un ordine.
     * @param {string} orderId - ID ordine del fornitore
     * @returns {Promise<{orderId: string, status: string, trackingUrl?: string, trackingNumber?: string}>}
     */
    async getOrderStatus(_orderId) {
        throw new Error(`${this.name}: getOrderStatus() non implementato`);
    }

    /**
     * Verifica la connessione al fornitore.
     * @returns {Promise<{connected: boolean, info?: object, error?: string}>}
     */
    async testConnection() {
        throw new Error(`${this.name}: testConnection() non implementato`);
    }

    /**
     * Il fornitore supporta la creazione di ordini automatici?
     * @returns {boolean}
     */
    get supportsOrders() {
        return false;
    }
}

module.exports = BaseSupplier;
