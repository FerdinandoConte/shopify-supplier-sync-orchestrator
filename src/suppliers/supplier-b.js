/**
 * SupplierB — Implementazione fornitore Supplier B.
 * 
 * Login automatico via POST /v1/account/login,
 * fetch completo prodotti da /v1/products_full_list_new (~1800 prodotti),
 * normalizzazione nel formato standard BaseSupplier.
 * 
 * Auth: Bearer token (ottenuto via login)
 * API: https://api.b2b.supplier-b-api.example.com
 */

const axios = require('axios');
const BaseSupplier = require('./base-supplier');

class SupplierB extends BaseSupplier {
    /**
     * @param {object} supplierConfig - Config da config.suppliers.supplier_b
     */
    constructor(supplierConfig) {
        super('supplier_b', supplierConfig);

        this.accessToken = this.config.token || null; // fallback statico
        this.client = axios.create({
            baseURL: this.config.baseUrl,
            headers: { 'Accept': 'application/json' },
            timeout: this.config.timeout || 60000,
        });
    }

    /**
     * Login via POST /v1/account/login e salva access_token.
     * @returns {Promise<string>} access_token
     */
    async login() {
        const response = await this.client.post('/v1/account/login', {
            username: this.config.email,
            password: this.config.password,
        });

        this.accessToken = response.data.access_token;
        return this.accessToken;
    }

    /**
     * Restituisce gli headers di autenticazione.
     * Se non c'è un token, esegue il login.
     * @returns {Promise<object>} headers con Authorization
     */
    async getAuthHeaders() {
        if (!this.accessToken) {
            await this.login();
        }
        return { 'Authorization': `Bearer ${this.accessToken}` };
    }

    /**
     * Esegue una richiesta autenticata. Re-login automatico su 401.
     * @param {string} method - 'get' | 'post'
     * @param {string} url - Path endpoint
     * @param {object} [options] - params, data, etc.
     * @returns {Promise<object>} response.data
     */
    async authRequest(method, url, options = {}) {
        const headers = await this.getAuthHeaders();

        try {
            const response = await this.client[method](url, {
                ...options,
                headers: { ...options.headers, ...headers },
            });
            return response.data;
        } catch (error) {
            // Re-login automatico su 401 (token scaduto)
            if (error.response && error.response.status === 401) {
                await this.login();
                const freshHeaders = { 'Authorization': `Bearer ${this.accessToken}` };
                const response = await this.client[method](url, {
                    ...options,
                    headers: { ...options.headers, ...freshHeaders },
                });
                return response.data;
            }
            throw error;
        }
    }

    /**
     * Verifica la connessione: login + GET /v1/account/me.
     * @returns {Promise<{connected: boolean, info?: object, error?: string}>}
     */
    async testConnection() {
        try {
            await this.login();
            const accountData = await this.authRequest('get', '/v1/account/me');
            return {
                connected: true,
                info: {
                    username: accountData.username,
                    companyName: accountData.company_name,
                    preferredSizing: accountData.preferred_sizing,
                    minQuantity: accountData.minimal_quantity,
                },
            };
        } catch (error) {
            return {
                connected: false,
                error: error.response
                    ? `${error.response.status}: ${JSON.stringify(error.response.data)}`
                    : error.message,
            };
        }
    }

    /**
     * Recupera tutti i prodotti Turum da /v1/products_full_list_new.
     * Endpoint single-call (no paginazione, restituisce ~1800 prodotti).
     * 
     * @param {object} [options]
     * @param {number} [options.limit] - Limita il numero di prodotti (per test)
     * @returns {Promise<Array>} Lista di prodotti normalizzati
     */
    async fetchProducts(options = {}) {
        const data = await this.authRequest('get', '/v1/products_full_list_new');

        let rawProducts = data.data || [];

        if (options.limit) {
            rawProducts = rawProducts.slice(0, options.limit);
        }

        const allProducts = [];

        for (const rawProduct of rawProducts) {
            try {
                const normalized = this.normalizeProduct(rawProduct);
                allProducts.push(normalized);
            } catch (err) {
                if (this.config.logErrors !== false) {
                    console.warn(`⚠️ Supplier B: skip prodotto ${rawProduct.sku || 'unknown'}: ${err.message}`);
                }
            }
        }

        return allProducts;
    }

    /**
     * Normalizza un prodotto dal formato Turum al formato standard.
     * 
     * Differenze da JKN:
     *   - brand è una stringa diretta (non un oggetto)
     *   - price è a livello prodotto (non per variante/offer)
     *   - variants[].variant_id, eu_size, size (US), stock
     *   - Nessun campo gender/category nell'API Turum
     *   - image è un URL diretto (non un array)
     * 
     * @param {object} rawProduct - Prodotto raw dall'API Turum
     * @returns {object} Prodotto normalizzato
     */
    normalizeProduct(rawProduct) {
        const variants = [];
        let totalStock = 0;

        if (rawProduct.variants && Array.isArray(rawProduct.variants)) {
            for (const v of rawProduct.variants) {
                const qty = v.stock || 0;
                totalStock += qty;
                variants.push({
                    supplierVariantId: v.variant_id,
                    sizeEU: v.eu_size || null,
                    sizeUS: v.size || null,
                    quantity: qty,
                    ean: v.ean || null,
                });
            }
        }

        return {
            supplierName: this.name,
            supplierProductId: rawProduct.sku, // Turum non ha un ID separato, SKU è l'ID
            sku: rawProduct.sku,
            name: rawProduct.name,
            brand: rawProduct.brand || 'Unknown',
            gender: this._inferGender(rawProduct.name),
            category: 'Sneakers', // Turum è solo sneakers
            imageUrl: rawProduct.image || null,
            price: parseFloat(rawProduct.price) || 0,
            currency: 'EUR',
            totalStock,
            variants,
        };
    }

    /**
     * Inferisci il genere dal nome del prodotto.
     * @param {string} name
     * @returns {string} 'WOMEN' | 'MEN' | 'UNISEX'
     */
    _inferGender(name) {
        if (!name) return 'UNISEX';
        const lower = name.toLowerCase();
        if (lower.includes("(women's)") || lower.includes('wmns') || lower.includes('(w)')) return 'WOMEN';
        if (lower.includes('(gs)') || lower.includes('(td)') || lower.includes('(ps)')) return 'UNISEX';
        return 'UNISEX';
    }

    // ─── Order Handling (Story 4.2) ───────────────────────────

    get orderHandler() {
        if (!this._orderHandler) {
            // Lazy load con require interno per evitare dipendenze circolari
            const { SupplierBOrderHandler } = require('../orders/supplier-b-order-handler');
            this._orderHandler = new SupplierBOrderHandler(this);
        }
        return this._orderHandler;
    }

    /**
     * Crea un ordine "Logical Reservation" (status PENDING_MANUAL).
     * Delega a SupplierBOrderHandler.
     */
    async createOrder(orderData) {
        return this.orderHandler.createReservation(orderData);
    }

    /**
     * Recupera lo stato di un ordine (o reservation).
     */
    async getOrderStatus(orderId) {
        return this.orderHandler.getOrderStatus(orderId);
    }

    /**
     * Turum ORA supporta ordini (in modalità reservation).
     */
    get supportsOrders() {
        return true;
    }
}

module.exports = SupplierB;
