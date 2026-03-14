/**
 * ShopifyAPI — Client per Shopify Admin REST API.
 * 
 * Funzionalità:
 *   - Paginazione cursor-based (Link header, rel="next")
 *   - Rate limiting con Retry-After e backoff esponenziale
 *   - CRUD: getProducts, createProduct, updateVariant, updateProductTags
 *   - Inventario: getLocations, buildInventoryMap, updateInventoryLevel, batchUpdate
 *   - testConnection per verifica setup
 * 
 * API Version: configurata in config.js (default 2024-10)
 */

const axios = require('axios');
const { config } = require('./config');

class ShopifyAPI {
    /**
     * @param {object} [options]
     * @param {number} [options.maxRetries=3] - Tentativi max su errore 429/5xx
     * @param {number} [options.rateLimitDelay=500] - ms minimo tra richieste
     */
    constructor(options = {}) {
        this.baseUrl = config.shopify.baseUrl;
        this.maxRetries = options.maxRetries || 3;
        this.rateLimitDelay = options.rateLimitDelay || 500;
        this.lastRequestTime = 0;

        this.client = axios.create({
            baseURL: this.baseUrl,
            timeout: config.shopify.timeout || 15000,
            headers: {
                'X-Shopify-Access-Token': config.shopify.accessToken,
                'Content-Type': 'application/json',
            },
        });
    }

    // ─── Internals ──────────────────────────────────────────────

    /** Promessa sleep */
    _sleep(ms) {
        return new Promise(resolve => setTimeout(resolve, ms));
    }

    /**
     * Applica rate limiting prima di ogni richiesta.
     * Attende almeno rateLimitDelay ms dall'ultima richiesta.
     */
    async _throttle() {
        const now = Date.now();
        const elapsed = now - this.lastRequestTime;
        if (elapsed < this.rateLimitDelay) {
            await this._sleep(this.rateLimitDelay - elapsed);
        }
        this.lastRequestTime = Date.now();
    }

    /**
     * Esegue una richiesta HTTP con retry su 429 / 5xx.
     * @param {string} method - 'get' | 'post' | 'put' | 'delete'
     * @param {string} url - path relativo (es: '/products.json')
     * @param {object} [options] - { params, data }
     * @returns {import('axios').AxiosResponse}
     */
    async _request(method, url, options = {}) {
        let lastError;

        for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
            await this._throttle();

            try {
                const response = await this.client.request({
                    method,
                    url,
                    params: options.params,
                    data: options.data,
                });

                console.log(`[Shopify] ✓ ${method.toUpperCase()} ${url} → ${response.status}`);
                return response;

            } catch (error) {
                lastError = error;
                const status = error.response?.status;

                // 429 Too Many Requests → rispetta Retry-After
                if (status === 429) {
                    const retryAfter = parseFloat(error.response.headers['retry-after'] || '2');
                    const waitMs = retryAfter * 1000;
                    console.warn(`[Shopify] ⚠ 429 Rate limited. Retry in ${retryAfter}s (attempt ${attempt + 1}/${this.maxRetries + 1})`);
                    await this._sleep(waitMs);
                    continue;
                }

                // 5xx Server Error → backoff esponenziale
                if (status >= 500) {
                    const waitMs = Math.pow(2, attempt) * 1000;
                    console.warn(`[Shopify] ⚠ ${status} Server error. Retry in ${waitMs / 1000}s (attempt ${attempt + 1}/${this.maxRetries + 1})`);
                    await this._sleep(waitMs);
                    continue;
                }

                // 4xx (non-429) → non ritentare
                console.error(`[Shopify] ✗ ${method.toUpperCase()} ${url} → ${status || error.message}`);
                if (error.response?.data) {
                    console.error(`[Shopify]   Errors:`, JSON.stringify(error.response.data.errors || error.response.data));
                }
                throw error;
            }
        }

        // Tutti i retry esauriti
        console.error(`[Shopify] ✗ ${method.toUpperCase()} ${url} → Tutti i ${this.maxRetries + 1} tentativi falliti`);
        throw lastError;
    }

    /**
     * Parsing Link header per paginazione cursor-based.
     * Shopify restituisce: <url>; rel="next", <url>; rel="previous"
     * 
     * @param {string|null} linkHeader
     * @returns {{ next: string|null, previous: string|null }}
     */
    _parseLinkHeader(linkHeader) {
        const result = { next: null, previous: null };
        if (!linkHeader) return result;

        const parts = linkHeader.split(',');
        for (const part of parts) {
            const match = part.match(/<([^>]+)>;\s*rel="(\w+)"/);
            if (match) {
                const [, url, rel] = match;
                if (rel === 'next' || rel === 'previous') {
                    result[rel] = url;
                }
            }
        }

        return result;
    }

    /**
     * Fetch paginato con cursor-based pagination (Link header).
     * @param {string} endpoint - es: '/products.json'
     * @param {string} resourceKey - es: 'products'
     * @param {object} [params] - query params iniziali
     * @param {number} [maxPages=100] - safety limit
     * @returns {Promise<Array>}
     */
    async _fetchPaginated(endpoint, resourceKey, params = {}, maxPages = 100) {
        const allItems = [];
        let nextUrl = null;
        let page = 0;

        // Prima richiesta con params normali
        const firstResponse = await this._request('get', endpoint, {
            params: { limit: 250, ...params },
        });

        const firstItems = firstResponse.data[resourceKey] || [];
        allItems.push(...firstItems);
        page++;

        console.log(`[Shopify] Pagina ${page}: ${firstItems.length} ${resourceKey}`);

        // Parsing Link header per la pagina successiva
        const firstLinks = this._parseLinkHeader(firstResponse.headers['link']);
        nextUrl = firstLinks.next;

        // Pagine successive via URL completo dal Link header
        while (nextUrl && page < maxPages) {
            const response = await this._request('get', nextUrl, {});
            const items = response.data[resourceKey] || [];
            allItems.push(...items);
            page++;

            console.log(`[Shopify] Pagina ${page}: ${items.length} ${resourceKey}`);

            const links = this._parseLinkHeader(response.headers['link']);
            nextUrl = links.next;
        }

        if (page >= maxPages) {
            console.warn(`[Shopify] ⚠ Raggiunto limite sicurezza di ${maxPages} pagine`);
        }

        return allItems;
    }

    // ─── Products ───────────────────────────────────────────────

    /**
     * Recupera TUTTI i prodotti dallo store (cursor-based pagination).
     * @param {object} [params] - Filtri opzionali (status, vendor, product_type, etc.)
     * @returns {Promise<Array>} Lista completa di prodotti Shopify
     */
    async getAllProducts(params = {}) {
        console.log('[Shopify] Recupero prodotti...');
        const products = await this._fetchPaginated('/products.json', 'products', params);
        console.log(`[Shopify] ✓ Totale prodotti recuperati: ${products.length}`);
        return products;
    }

    /**
     * Recupera un singolo prodotto per ID.
     * @param {number|string} productId
     * @returns {Promise<object>} Prodotto Shopify
     */
    async getProduct(productId) {
        const response = await this._request('get', `/products/${productId}.json`);
        return response.data.product;
    }

    /**
     * Crea un nuovo prodotto su Shopify.
     * 
     * @param {object} productData
     * @param {string} productData.title - Nome prodotto
     * @param {string} [productData.body_html] - Descrizione HTML
     * @param {string} [productData.vendor] - Brand/vendor
     * @param {string} [productData.product_type] - Tipo prodotto
     * @param {string} [productData.tags] - Tags, comma-separated
     * @param {string} [productData.status] - 'active' | 'draft' | 'archived'
     * @param {Array} [productData.variants] - Varianti con price, sku, option1, etc.
     * @param {Array} [productData.images] - Immagini con src url
     * @returns {Promise<object>} Prodotto creato
     */
    async createProduct(productData) {
        console.log(`[Shopify] Creazione prodotto: ${productData.title}`);

        const response = await this._request('post', '/products.json', {
            data: { product: productData },
        });

        const product = response.data.product;
        console.log(`[Shopify] ✓ Prodotto creato: ID ${product.id} — ${product.title} (${product.variants?.length || 0} varianti)`);
        return product;
    }

    /**
     * Aggiorna una variante (prezzo, compare_at_price, SKU, etc.).
     * 
     * @param {number|string} variantId
     * @param {object} data - Campi da aggiornare
     * @param {string} [data.price] - Prezzo di vendita
     * @param {string} [data.compare_at_price] - Prezzo barrato
     * @param {string} [data.sku] - SKU
     * @param {string} [data.option1] - Opzione 1 (es: taglia)
     * @returns {Promise<object>} Variante aggiornata
     */
    async updateVariant(variantId, data) {
        const response = await this._request('put', `/variants/${variantId}.json`, {
            data: { variant: { id: variantId, ...data } },
        });

        const variant = response.data.variant;
        console.log(`[Shopify] ✓ Variante ${variantId} aggiornata`);
        return variant;
    }

    /**
     * Aggiorna i tags di un prodotto.
     * Utile per tracciare il fornitore attivo (es: "supplier:jkn").
     * 
     * @param {number|string} productId
     * @param {string} tags - Tags comma-separated
     * @returns {Promise<object>} Prodotto aggiornato
     */
    async updateProductTags(productId, tags) {
        const response = await this._request('put', `/products/${productId}.json`, {
            data: { product: { id: productId, tags } },
        });

        const product = response.data.product;
        console.log(`[Shopify] ✓ Tags prodotto ${productId} aggiornati: "${tags}"`);
        return product;
    }

    // ─── Inventory ──────────────────────────────────────────────

    /**
     * Recupera tutte le locations dell'inventario.
     * @returns {Promise<Array>} Lista di locations
     */
    async getLocations() {
        const response = await this._request('get', '/locations.json');
        const locations = response.data.locations || [];
        console.log(`[Shopify] ✓ ${locations.length} location(s) trovate`);

        if (locations.length > 0) {
            console.log(`[Shopify]   Principale: ${locations[0].name} (ID: ${locations[0].id})`);
        }

        return locations;
    }

    /**
     * Costruisce mappa SKU → Inventory Item per lookup veloce.
     * Usa cursor-based pagination per fetchare tutti i prodotti.
     * 
     * @returns {Promise<Map<string, object>>} Mappa SKU → { productId, variantId, inventoryItemId, currentQuantity, title, tags }
     */
    async buildInventoryMap() {
        const products = await this.getAllProducts();
        const inventoryMap = new Map();

        for (const product of products) {
            for (const variant of product.variants || []) {
                if (variant.sku) {
                    inventoryMap.set(variant.sku, {
                        productId: product.id,
                        variantId: variant.id,
                        inventoryItemId: variant.inventory_item_id,
                        currentQuantity: variant.inventory_quantity,
                        title: `${product.title}${variant.title !== 'Default Title' ? ' - ' + variant.title : ''}`,
                        tags: product.tags ? product.tags.split(',').map(t => t.trim()) : [],
                    });
                }
            }
        }

        console.log(`[Shopify] ✓ Mappa inventario: ${inventoryMap.size} SKU`);
        return inventoryMap;
    }

    /**
     * Aggiorna la quantità di un inventory item per una location.
     * 
     * @param {number|string} inventoryItemId
     * @param {number|string} locationId
     * @param {number} newQuantity
     * @returns {Promise<object>}
     */
    async updateInventoryLevel(inventoryItemId, locationId, newQuantity) {
        const response = await this._request('post', '/inventory_levels/set.json', {
            data: {
                inventory_item_id: inventoryItemId,
                location_id: locationId,
                available: newQuantity,
            },
        });

        console.log(`[Shopify] ✓ Inventario: item ${inventoryItemId} → ${newQuantity}`);
        return response.data;
    }

    /**
     * Batch update di inventory levels con supporto dry-run.
     * 
     * @param {Array<{sku: string, inventoryItemId: number, oldQuantity: number, newQuantity: number}>} updates
     * @param {number|string} locationId
     * @returns {Promise<{success: Array, failed: Array, skipped: Array}>}
     */
    async batchUpdateInventory(updates, locationId) {
        console.log(`[Shopify] Batch update: ${updates.length} prodotti...`);

        const results = { success: [], failed: [], skipped: [] };

        for (const update of updates) {
            try {
                if (config.dryRun) {
                    console.log(`[DRY RUN] ${update.sku}: ${update.oldQuantity} → ${update.newQuantity}`);
                    results.skipped.push(update);
                    continue;
                }

                await this.updateInventoryLevel(
                    update.inventoryItemId,
                    locationId,
                    update.newQuantity
                );
                results.success.push(update);

            } catch (error) {
                console.error(`[Shopify] ✗ Errore ${update.sku}: ${error.message}`);
                results.failed.push({ ...update, error: error.message });
            }
        }

        console.log(`[Shopify] Batch completato: ✓ ${results.success.length} | ✗ ${results.failed.length} | ⊘ ${results.skipped.length}`);
        return results;
    }

    // ─── Diagnostics ────────────────────────────────────────────

    /**
     * Test completo della connessione API.
     * Verifica: shop info, locations, conteggio prodotti.
     * 
     * @returns {Promise<{success: boolean, shopName?: string, productCount?: number, locationCount?: number, error?: string}>}
     */
    async testConnection() {
        try {
            console.log('[Shopify] Test connessione...');

            // 1. Shop info
            const shopResponse = await this._request('get', '/shop.json');
            const shopName = shopResponse.data.shop.name;
            console.log(`[Shopify] ✓ Connesso a: ${shopName}`);

            // 2. Locations
            const locations = await this.getLocations();

            // 3. Product count
            const countResponse = await this._request('get', '/products/count.json');
            const productCount = countResponse.data.count;
            console.log(`[Shopify] ✓ ${productCount} prodotti nello store`);

            return {
                success: true,
                shopName,
                productCount,
                locationCount: locations.length,
            };
        } catch (error) {
            console.error(`[Shopify] ✗ Test fallito: ${error.message}`);
            return { success: false, error: error.message };
        }
    }
    // ─── Orders & Fulfillment ───────────────────────────────────

    /**
     * Recupera ordini aperti (non fulfilled o partial).
     * @param {object} [params]
     * @returns {Promise<Array>} Lista ordini
     */
    async getOpenOrders(params = {}) {
        console.log('[Shopify] Recupero ordini aperti...');
        const mergedParams = {
            status: 'open',
            fulfillment_status: 'unfulfilled', // o 'partial' separatamente se serve
            ...params
        };
        // Nota: Shopify API fulfillment_status filtro è un po' tricky. 
        // 'unfulfilled' torna null. 'partial' torna partial.

        // Fetch unfulfilled
        const unfulfilled = await this._fetchPaginated('/orders.json', 'orders', mergedParams);

        // Fetch partial (se serve, opzionale per ora, assumiamo check su unfulfilled)
        // const partial = await ... 

        console.log(`[Shopify] ✓ Trovati ${unfulfilled.length} ordini aperti e non spediti`);
        return unfulfilled;
    }

    /**
     * Aggiorna un ordine (tags, note_attributes, note).
     * @param {number|string} orderId
     * @param {object} data - { tags, note_attributes: [...] }
     * @returns {Promise<object>} Ordine aggiornato
     */
    async updateOrder(orderId, data) {
        const response = await this._request('put', `/orders/${orderId}.json`, {
            data: { order: { id: orderId, ...data } },
        });
        console.log(`[Shopify] ✓ Ordine ${orderId} aggiornato`);
        return response.data.order;
    }

    /**
     * Crea un fulfillment per un ordine (o line items specifici).
     * 
     * @param {object} fulfillmentData
     * @param {number|string} fulfillmentData.order_id - Obbligatorio per fulfillment V2/Legacy?
     * @param {string} [fulfillmentData.location_id] - Location ID
     * @param {string} [fulfillmentData.tracking_number]
     * @param {string} [fulfillmentData.tracking_company]
     * @param {Array} [fulfillmentData.line_items] - [{id: line_item_id, quantity: x}]
     * @returns {Promise<object>} Fulfillment creato
     */
    async createFulfillment(fulfillmentData) {
        // Shopify API 2024-10 usa fulfillment/create_v2 o post /fulfillments.json
        // Endpoint standard: POST /orders/{order_id}/fulfillments.json

        const orderId = fulfillmentData.order_id;
        if (!orderId) throw new Error('order_id richiesto per createFulfillment');

        const payload = {
            fulfillment: {
                location_id: fulfillmentData.location_id, // Opzionale se Shopify lo deduce
                tracking_number: fulfillmentData.tracking_number,
                tracking_company: fulfillmentData.tracking_company,
                line_items: fulfillmentData.line_items,
                notify_customer: true,
            }
        };

        const response = await this._request('post', `/orders/${orderId}/fulfillments.json`, {
            data: payload
        });

        console.log(`[Shopify] ✓ Fulfillment creato per ordine ${orderId} (Tracking: ${fulfillmentData.tracking_number})`);
        return response.data.fulfillment;
    }
}

module.exports = ShopifyAPI;
