/**
 * SupplierAOrderHandler — Gestore ordini dropshipping via Supplier A API.
 * 
 * Endpoints:
 *   POST /orders/create     — Crea ordine con billing, shipping, items
 *   GET  /orders/get/{pk}   — Dettagli e stato ordine
 *   GET  /orders/list       — Lista ordini con filtro status
 *   GET  /meta              — Metadata (MOQ ordine globale)
 * 
 * Auth: X-Api-Key header (stesso client del SupplierA)
 * Debug mode: gli ordini creati in debug non sono reali.
 * 
 * Idempotency: header Idempotency-Key = "shopify-{shopifyOrderId}" 
 *              per evitare duplicati. TTL 300s lato server.
 */

const { config } = require('../config');

// Status ordine Supplier A
const ORDER_STATUS = {
    PENDING: 'PENDING',
    CONFIRMED: 'CONFIRMED',
    PROCESSING: 'PROCESSING',
    SHIPPED: 'SHIPPED',
    DELIVERED: 'DELIVERED',
    CANCELLED: 'CANCELLED',
};

// Errori specifici Supplier A (order-level)
const ORDER_ERRORS = {
    EMPTY_ITEMS: 'empty_order_items_list',
    INCORRECT_ITEMS: 'incorrect_items_payload',
    INVALID_ITEMS: 'invalid_order_items_payload',
    OFFER_MOQ_NOT_MET: 'offer_minimum_order_quantity_not_met',
    ORDER_MOQ_NOT_MET: 'order_minimum_order_quantity_not_met',
    STOCK_OFFER_NOT_FOUND: 'stock_offer_not_found',
    PROMO_INACTIVE: 'promo_code_inactive',
    PROMO_USAGE_LIMIT: 'promo_code_usage_limit_exceeded',
    PROMO_INVALID: 'promo_code_invalid',
    PROMO_WRONG_CURRENCY: 'promo_code_incorrect_currency',
};

// Errori item-level
const ITEM_ERRORS = {
    QUANTITY_INVALID: 'item_quantity_must_be_greater_than_zero',
    DUPLICATE_SIZE: 'duplicate_size_entry_pk_in_items',
    SIZE_NOT_FOUND: 'size_entry_not_found',
    STOCK_EXCEEDED: 'size_entry_stock_quantity_exceeded',
};

class SupplierAOrderHandler {
    /**
     * @param {import('axios').AxiosInstance} client - Axios client configurato con baseURL e auth
     */
    constructor(client) {
        if (!client) {
            throw new Error('SupplierAOrderHandler: axios client richiesto');
        }
        this.client = client;
    }

    // ─── Validation ───────────────────────────────────────────

    /**
     * Valida i dati ordine prima dell'invio.
     * @param {object} orderData
     * @throws {Error} se la validazione fallisce
     */
    validateOrderData(orderData) {
        const errors = [];

        // Items
        if (!orderData.items || !Array.isArray(orderData.items) || orderData.items.length === 0) {
            errors.push('items: almeno un articolo richiesto');
        } else {
            orderData.items.forEach((item, i) => {
                if (!item.supplierVariantId && !item.size_entry_pk) {
                    errors.push(`items[${i}]: size_entry_pk (supplierVariantId) richiesto`);
                }
                if (!item.quantity || item.quantity < 1) {
                    errors.push(`items[${i}]: quantity deve essere >= 1`);
                }
            });
        }

        // Shipping address
        const addr = orderData.shippingAddress;
        if (!addr) {
            errors.push('shippingAddress: richiesto');
        } else {
            const requiredFields = ['fullName', 'street', 'city', 'zipCode', 'country'];
            for (const field of requiredFields) {
                if (!addr[field]) {
                    errors.push(`shippingAddress.${field}: richiesto`);
                }
            }
            // Country code ISO 3166-1 alpha-2
            if (addr.country && !/^\w{2}$/.test(addr.country)) {
                errors.push('shippingAddress.country: deve essere codice ISO alpha-2 (es: IT, PL, DE)');
            }
            // Almeno email o phone
            if (!addr.email && !addr.phone) {
                errors.push('shippingAddress: almeno email o phone richiesto');
            }
        }

        if (errors.length > 0) {
            const err = new Error(`Validazione ordine fallita:\n  - ${errors.join('\n  - ')}`);
            err.code = 'VALIDATION_ERROR';
            err.details = errors;
            throw err;
        }
    }

    // ─── Payload Building ─────────────────────────────────────

    /**
     * Costruisce il payload per POST /orders/create.
     * 
     * @param {object} orderData
     * @param {object} orderData.shippingAddress - Indirizzo spedizione
     * @param {Array<{supplierVariantId: string, quantity: number}>} orderData.items
     * @param {string} [orderData.shopifyOrderId] - Riferimento ordine Shopify
     * @returns {object} Payload API Supplier A
     */
    buildOrderPayload(orderData) {
        const billing = config.billing;

        return {
            billing_address: {
                company_name: billing.companyName,
                full_name: billing.fullName,
                vat_id: billing.vatId,
                street: billing.street,
                city: billing.city,
                zip_code: billing.zipCode,
                country: billing.country,
            },
            shipping_address: {
                full_name: orderData.shippingAddress.fullName,
                company_name: orderData.shippingAddress.companyName || null,
                street: orderData.shippingAddress.street,
                city: orderData.shippingAddress.city,
                zip_code: orderData.shippingAddress.zipCode,
                country: orderData.shippingAddress.country,
                email: orderData.shippingAddress.email || null,
                phone: orderData.shippingAddress.phone || null,
            },
            items: orderData.items.map(item => ({
                size_entry_pk: item.supplierVariantId || item.size_entry_pk,
                quantity: item.quantity,
            })),
            comment: orderData.shopifyOrderId
                ? `Shopify Order #${orderData.shopifyOrderId}`
                : null,
        };
    }

    /**
     * Genera idempotency key dall'ID ordine Shopify.
     * @param {string} [shopifyOrderId]
     * @returns {string|null}
     */
    buildIdempotencyKey(shopifyOrderId) {
        if (!shopifyOrderId) return null;
        return `shopify-${shopifyOrderId}`;
    }

    // ─── API Calls ────────────────────────────────────────────

    /**
     * Crea un ordine su Supplier A.
     * 
     * @param {object} orderData
     * @param {object} orderData.shippingAddress
     * @param {string} orderData.shippingAddress.fullName
     * @param {string} orderData.shippingAddress.street
     * @param {string} orderData.shippingAddress.city
     * @param {string} orderData.shippingAddress.zipCode
     * @param {string} orderData.shippingAddress.country - ISO 3166-1 alpha-2
     * @param {string} [orderData.shippingAddress.email]
     * @param {string} [orderData.shippingAddress.phone]
     * @param {string} [orderData.shippingAddress.companyName]
     * @param {Array<{supplierVariantId: string, quantity: number}>} orderData.items
     * @param {string} [orderData.shopifyOrderId]
     * @returns {Promise<object>} Ordine normalizzato
     */
    async createOrder(orderData) {
        // 1. Validazione
        this.validateOrderData(orderData);

        // 2. Build payload
        const payload = this.buildOrderPayload(orderData);
        const idempotencyKey = this.buildIdempotencyKey(orderData.shopifyOrderId);

        console.log(`[Supplier A Order] Creazione ordine: ${payload.items.length} articoli → ${payload.shipping_address.city}, ${payload.shipping_address.country}`);

        // 3. Invio
        try {
            const headers = {};
            if (idempotencyKey) {
                headers['Idempotency-Key'] = idempotencyKey;
            }

            const response = await this.client.post('/orders/create', payload, { headers });

            const order = this.normalizeOrderDetails(response.data);

            // Check idempotency status
            const idempotencyStatus = response.headers['x-idempotency-status'];
            if (idempotencyStatus === 'hit') {
                console.log(`[Supplier A Order] ⚠ Ordine duplicato (idempotency hit): ${order.orderId}`);
                order.isDuplicate = true;
            } else {
                console.log(`[Supplier A Order] ✓ Ordine creato: ${order.orderId} — ${order.status} — €${order.totalAmount}`);
            }

            return order;

        } catch (error) {
            throw this._handleOrderError(error);
        }
    }

    /**
     * Recupera dettagli e stato di un ordine.
     * 
     * @param {string} orderPk - UUID dell'ordine Supplier A
     * @returns {Promise<object>} Ordine normalizzato
     */
    async getOrderStatus(orderPk) {
        try {
            const response = await this.client.get(`/orders/get/${orderPk}`);
            const order = this.normalizeOrderDetails(response.data);
            console.log(`[Supplier A Order] Stato ordine ${orderPk}: ${order.status}`);
            return order;
        } catch (error) {
            if (error.response?.status === 422) {
                const err = new Error(`Ordine non trovato: ${orderPk}`);
                err.code = 'ORDER_NOT_FOUND';
                throw err;
            }
            throw error;
        }
    }

    /**
     * Lista ordini con filtri e paginazione.
     * 
     * @param {object} [options]
     * @param {string[]} [options.status] - Filtro status (es: ['PENDING', 'SHIPPED'])
     * @param {number} [options.page=0] - Numero pagina (0-based)
     * @param {number} [options.pageSize=20] - Risultati per pagina
     * @param {string} [options.sortBy='created_at'] - Campo ordinamento
     * @param {boolean} [options.descending=true] - Ordine decrescente
     * @returns {Promise<{orders: Array, totalCount: number}>}
     */
    async listOrders(options = {}) {
        const params = {
            page: options.page || 0,
            page_size: options.pageSize || 20,
            sort_by: options.sortBy || 'created_at',
            descending: options.descending !== undefined ? options.descending : true,
        };

        if (options.status && options.status.length > 0) {
            params.status = options.status;
        }

        const response = await this.client.get('/orders/list', { params });
        const data = response.data;

        const orders = (data.data || []).map(o => ({
            orderId: o.pk,
            status: o.status,
            createdAt: o.created_at,
            trackingUrl: o.tracking_url,
            totalAmount: o.total_amount,
            currency: o.currency,
        }));

        console.log(`[Supplier A Order] Lista ordini: ${orders.length}/${data.total_count} totali`);

        return {
            orders,
            totalCount: data.total_count,
        };
    }

    /**
     * Recupera metadata dell'integrazione (es: MOQ ordine globale).
     * 
     * @returns {Promise<{orderMoq: number}>}
     */
    async getMetadata() {
        const response = await this.client.get('/meta');
        const meta = response.data;

        console.log(`[Supplier A Order] Metadata: MOQ ordine = ${meta.order_moq}`);

        return {
            orderMoq: meta.order_moq,
        };
    }

    // ─── Normalization ────────────────────────────────────────

    /**
     * Normalizza IntegrationOrderDetailsDTO nel formato standard.
     * 
     * @param {object} raw - Risposta API /orders/get o /orders/create
     * @returns {object} Ordine normalizzato
     */
    normalizeOrderDetails(raw) {
        return {
            orderId: raw.pk,
            status: raw.status,
            comment: raw.comment,
            createdAt: raw.created_at,
            totalAmount: raw.total_amount,
            itemsTotalAmount: raw.items_total_amount,
            shippingCost: raw.shipping_cost,
            currency: raw.currency,
            freeShipping: raw.free_shipping_qualified,
            trackingUrl: raw.tracking_url,
            invoices: (raw.invoices || []).map(inv => ({
                id: inv.pk,
                fileUrl: inv.file_url,
                type: inv.type,
                issuedAt: inv.issued_at,
            })),
            items: (raw.items || []).map(item => ({
                id: item.pk,
                productName: item.product_name,
                sku: item.sku,
                ean: item.ean,
                sizeEU: item.size_eu,
                sizeUS: item.size_us,
                quantity: item.quantity,
                priceAtOrderTime: item.price_at_order_time,
                currency: item.currency_at_order_time,
                brand: item.brand_name,
            })),
            shippingAddress: raw.shipping_address ? {
                fullName: raw.shipping_address.full_name,
                companyName: raw.shipping_address.company_name,
                city: raw.shipping_address.city,
                street: raw.shipping_address.street,
                zipCode: raw.shipping_address.zip_code,
                country: raw.shipping_address.country,
                email: raw.shipping_address.email,
                phone: raw.shipping_address.phone,
            } : null,
            billingAddress: raw.billing_address ? {
                companyName: raw.billing_address.company_name,
                fullName: raw.billing_address.full_name,
                vatId: raw.billing_address.vat_id,
                city: raw.billing_address.city,
                street: raw.billing_address.street,
                zipCode: raw.billing_address.zip_code,
                country: raw.billing_address.country,
            } : null,
        };
    }

    // ─── Error Handling ───────────────────────────────────────

    /**
     * Parsing errori specifici Supplier A e conversione in Error con codice.
     * @param {Error} error - Errore Axios
     * @returns {Error} Errore arricchito
     */
    _handleOrderError(error) {
        if (!error.response) {
            return error; // Errore di rete
        }

        const status = error.response.status;
        const data = error.response.data;

        // 400 — Business errors
        if (status === 400) {
            const detail = data?.detail;
            const context = data?.context;

            let message;
            let code;

            switch (detail) {
                case ORDER_ERRORS.OFFER_MOQ_NOT_MET:
                    code = 'OFFER_MOQ_NOT_MET';
                    message = `MOQ offerta non raggiunto: ${JSON.stringify(context)}`;
                    break;
                case ORDER_ERRORS.ORDER_MOQ_NOT_MET:
                    code = 'ORDER_MOQ_NOT_MET';
                    message = `MOQ ordine non raggiunto: richiesti ${context?.required_moq}, ordinati ${context?.total_order_quantity}`;
                    break;
                case ORDER_ERRORS.STOCK_OFFER_NOT_FOUND:
                    code = 'STOCK_OFFER_NOT_FOUND';
                    message = 'Offerta stock non trovata';
                    break;
                case ORDER_ERRORS.EMPTY_ITEMS:
                    code = 'EMPTY_ITEMS';
                    message = 'Lista articoli vuota';
                    break;
                case ORDER_ERRORS.PROMO_INVALID:
                case ORDER_ERRORS.PROMO_INACTIVE:
                case ORDER_ERRORS.PROMO_USAGE_LIMIT:
                    code = 'PROMO_ERROR';
                    message = `Errore promo code: ${detail}`;
                    break;
                default:
                    code = 'ORDER_BUSINESS_ERROR';
                    message = `Errore ordine Supplier A: ${detail || JSON.stringify(data)}`;
            }

            const err = new Error(message);
            err.code = code;
            err.jknDetail = detail;
            err.jknContext = context;
            err.httpStatus = status;
            return err;
        }

        // 422 — Validation errors (items payload)
        if (status === 422) {
            const detail = data?.detail;
            let message;
            let code = 'VALIDATION_ERROR';

            if (typeof detail === 'string' && detail === 'invalid_items_payload') {
                const context = data?.context || [];
                const itemErrors = context.map(c => `  item[${c.idx}]: ${c.detail}`).join('\n');
                message = `Payload articoli non valido:\n${itemErrors}`;
                code = 'INVALID_ITEMS_PAYLOAD';
            } else if (Array.isArray(detail)) {
                // Pydantic validation errors
                const fieldErrors = detail.map(d => `  ${d.loc.join('.')}: ${d.msg}`).join('\n');
                message = `Errore validazione:\n${fieldErrors}`;
            } else {
                message = `Errore validazione Supplier A: ${JSON.stringify(data)}`;
            }

            const err = new Error(message);
            err.code = code;
            err.jknDetail = detail;
            err.httpStatus = status;
            return err;
        }

        // Other errors
        const err = new Error(`Errore API Supplier A (${status}): ${JSON.stringify(data)}`);
        err.code = 'Supplier A_API_ERROR';
        err.httpStatus = status;
        return err;
    }
}

module.exports = { SupplierAOrderHandler, ORDER_STATUS, ORDER_ERRORS, ITEM_ERRORS };
