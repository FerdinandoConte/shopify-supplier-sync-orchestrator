/**
 * SupplierA — Implementazione fornitore Supplier A.
 * 
 * Fetch paginato di ~12,680 prodotti da /products/list,
 * normalizzazione nel formato standard BaseSupplier.
 * 
 * Auth: X-Api-Key header
 * Docs: https://api.supplier-a-api.example.com/api/v1/integration
 */

const axios = require('axios');
const BaseSupplier = require('./base-supplier');
const { SupplierAOrderHandler } = require('../orders/supplier-a-order-handler');

class SupplierA extends BaseSupplier {
    /**
     * @param {object} supplierConfig - Config da config.suppliers.supplier_a
     */
    constructor(supplierConfig) {
        super('supplier_a', supplierConfig);

        this.client = axios.create({
            baseURL: this.config.baseUrl,
            headers: {
                'X-Api-Key': this.config.apiKey,
                'Accept': 'application/json',
            },
            timeout: this.config.timeout || 30000,
        });

        // Lazy order handler — condivide lo stesso client HTTP
        this._orderHandler = null;
    }

    /**
     * Ritorna l'order handler, istanziandolo al primo accesso.
     * @returns {SupplierAOrderHandler}
     */
    get orderHandler() {
        if (!this._orderHandler) {
            this._orderHandler = new SupplierAOrderHandler(this.client);
        }
        return this._orderHandler;
    }

    /**
     * Verifica la connessione all'API JKN tramite /auth/verify.
     * @returns {Promise<{connected: boolean, info?: object, error?: string}>}
     */
    async testConnection() {
        try {
            const response = await this.client.get('/auth/verify');
            return {
                connected: response.data.status === 'ok',
                info: {
                    isDebug: response.data.is_debug,
                    rateLimit: response.data.rate_limit,
                },
            };
        } catch (error) {
            return {
                connected: false,
                error: error.response
                    ? `${error.response.status}: ${error.response.statusText}`
                    : error.message,
            };
        }
    }

    /**
     * Recupera tutti i prodotti JKN con fetch paginato.
     * 
     * @param {object} [options]
     * @param {number} [options.maxPages=Infinity] - Limite pagine (per test)
     * @param {number} [options.pageSize] - Prodotti per pagina (default da config, max 1000)
     * @returns {Promise<Array>} Lista di prodotti normalizzati
     */
    async fetchProducts(options = {}) {
        const pageSize = options.pageSize || this.config.pageSize || 1000;
        const maxPages = options.maxPages || Infinity;
        const allProducts = [];

        let currentPage = 0;
        let totalPages = 1; // verrà aggiornato dalla prima risposta

        while (currentPage < totalPages && currentPage < maxPages) {
            const response = await this.client.get('/products/list', {
                params: {
                    page: currentPage,
                    page_size: pageSize,
                },
            });

            const { products, pagination_metadata } = response.data;

            // Aggiorna il totale pagine dalla risposta
            if (pagination_metadata) {
                totalPages = pagination_metadata.total_pages;
            }

            // Normalizza e accumula
            for (const rawProduct of products) {
                try {
                    const normalized = this.normalizeProduct(rawProduct);
                    allProducts.push(normalized);
                } catch (err) {
                    // Skip prodotti malformati, log warning
                    if (this.config.logErrors !== false) {
                        console.warn(`⚠️ Supplier A: skip prodotto ${rawProduct.sku || rawProduct.pk}: ${err.message}`);
                    }
                }
            }

            currentPage++;
        }

        return allProducts;
    }

    /**
     * Normalizza un prodotto dal formato JKN al formato standard.
     * 
     * Mapping:
     *   product.pk              → supplierProductId
     *   product.sku             → sku
     *   product.name            → name
     *   product.brand.name      → brand
     *   product.gender          → gender
     *   product.category.name   → category
     *   product.images[0]       → imageUrl
     *   product.offers[0].price → price
     *   product.stock_count     → totalStock
     *   offer.sizes[]           → variants[]
     * 
     * @param {object} rawProduct - Prodotto raw dall'API JKN
     * @returns {object} Prodotto normalizzato
     */
    normalizeProduct(rawProduct) {
        // Prendi la prima offer (tipicamente una sola per prodotto JKN)
        const offer = rawProduct.offers && rawProduct.offers.length > 0
            ? rawProduct.offers[0]
            : null;

        // Estrai varianti (taglie) da tutte le offers
        const variants = [];
        if (rawProduct.offers) {
            for (const off of rawProduct.offers) {
                if (off.sizes) {
                    for (const size of off.sizes) {
                        variants.push({
                            supplierVariantId: size.pk,
                            sizeEU: size.size_eu || null,
                            sizeUS: size.size_us || null,
                            quantity: size.quantity || 0,
                            ean: size.ean || null,
                        });
                    }
                }
            }
        }

        return {
            supplierName: this.name,
            supplierProductId: rawProduct.pk,
            sku: rawProduct.sku,
            name: rawProduct.name,
            brand: rawProduct.brand ? rawProduct.brand.name : 'Unknown',
            gender: rawProduct.gender || 'UNISEX',
            category: rawProduct.category ? rawProduct.category.name : 'Other',
            imageUrl: rawProduct.images && rawProduct.images.length > 0
                ? rawProduct.images[0].image_url
                : null,
            price: offer ? parseFloat(offer.price) : 0,
            currency: offer ? offer.price_currency : 'EUR',
            totalStock: rawProduct.stock_count || 0,
            variants,
        };
    }

    /**
     * Crea un ordine dropshipping su JKN.
     * Delega al SupplierAOrderHandler per validazione, payload e invio.
     * 
     * @param {object} orderData - Vedi BaseSupplier.createOrder()
     * @returns {Promise<{orderId: string, status: string, totalAmount: string, trackingUrl: string|null}>}
     */
    async createOrder(orderData) {
        return this.orderHandler.createOrder(orderData);
    }

    /**
     * Controlla lo stato di un ordine JKN.
     * 
     * @param {string} orderId - UUID dell'ordine JKN
     * @returns {Promise<{orderId: string, status: string, trackingUrl: string|null}>}
     */
    async getOrderStatus(orderId) {
        return this.orderHandler.getOrderStatus(orderId);
    }

    /**
     * JKN supporta ordini automatici via /orders/create.
     */
    get supportsOrders() {
        return true;
    }
}

module.exports = SupplierA;
