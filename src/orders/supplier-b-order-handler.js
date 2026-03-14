/**
 * SupplierBOrderHandler — Gestore ordini "Logical Reservation" per Supplier B.
 * 
 * Poiché l'API Supplier B non espone un endpoint affidabile per check stock puntuale
 * o creazione ordini automatica, questo handler:
 * 
 * 1. checkStock(items): Scarica il listino completo (unica fonte truth) e verifica disponibilità.
 * 2. createReservation(orderData): Se stock OK, crea un "ordine logico" con stato PENDING_MANUAL.
 * 
 * Questo segnala che l'ordine deve essere PROCESSATO MANUALMENTE sul sito Supplier B.
 */

const { v4: uuidv4 } = require('uuid');

// Status personalizzati per flusso semi-automatico
const ORDER_STATUS = {
    PENDING_MANUAL: 'PENDING_MANUAL', // Richiede intervento umano
    COMPLETED: 'COMPLETED',           // Segnato come fatto (manuale)
    CANCELLED: 'CANCELLED',           // Annullato
};

class SupplierBOrderHandler {
    /**
     * @param {import('../suppliers/supplier-b')} supplier - Istanza SupplierB per fetchProducts
     */
    constructor(supplier) {
        if (!supplier) {
            throw new Error('SupplierBOrderHandler: supplier richiesto');
        }
        this.supplier = supplier;
    }

    // ─── Stock Check ──────────────────────────────────────────

    /**
     * Verifica disponibilità stock e prezzi scaricando il listino aggiornato.
     * 
     * @param {Array<{supplierVariantId: string, quantity: number, expectedPrice?: number}>} items
     * @returns {Promise<{available: boolean, details: Array, errors: Array}>}
     */
    async checkStock(items) {
        // 1. Fetch full list (unica fonte affidabile)
        // Nota: Supplier B fetchProducts ritorna già il formato normalizzato
        const allProducts = await this.supplier.fetchProducts();

        const results = {
            available: true,
            details: [],
            errors: [],
        };

        // Mappa per lookup veloce variantId -> variant
        // Struttura mappa: variantId -> { variant, product }
        const variantMap = new Map();
        for (const p of allProducts) {
            for (const v of p.variants) {
                if (v.supplierVariantId) {
                    variantMap.set(v.supplierVariantId, { variant: v, product: p });
                }
            }
        }

        // 2. Verifica ogni item
        for (const item of items) {
            const found = variantMap.get(item.supplierVariantId);

            if (!found) {
                results.available = false;
                results.errors.push(`Variante non trovata: ${item.supplierVariantId}`);
                continue;
            }

            const { variant, product } = found;

            if (variant.quantity < item.quantity) {
                results.available = false;
                results.errors.push(`Stock insufficiente per ${product.sku} (EU ${variant.sizeEU}): richiesti ${item.quantity}, disponibili ${variant.quantity}`);
            }

            // Price check warning (non bloccante, ma importante)
            let priceMsg = 'OK';
            if (item.expectedPrice && Math.abs(item.expectedPrice - product.price) > 0.01) {
                priceMsg = `⚠️ Prezzo variato: atteso €${item.expectedPrice}, reale €${product.price}`;
            }

            results.details.push({
                supplierVariantId: item.supplierVariantId,
                sku: product.sku,
                name: product.name,
                size: variant.sizeEU,
                availableStock: variant.quantity,
                requestedQuantity: item.quantity,
                price: product.price,
                status: priceMsg,
            });
        }

        return results;
    }

    // ─── Reservation ──────────────────────────────────────────

    /**
     * Crea un "Logical Reservation" (ordine placeholder).
     * Non invia nulla a Supplier B, ma valida lo stock corrente.
     * 
     * @param {object} orderData
     * @param {object} orderData.shippingAddress
     * @param {Array} orderData.items
     * @param {string} [orderData.shopifyOrderId]
     * @returns {Promise<object>} Ordine placeholder con stato PENDING_MANUAL
     */
    async createReservation(orderData) {
        console.log(`[Supplier B Reservation] Checking stock per ordine Shopify ${orderData.shopifyOrderId || '?'}`);

        // 1. Check stock live
        const stockResult = await this.checkStock(orderData.items);

        if (!stockResult.available) {
            const err = new Error(`Stock non disponibile:\n  - ${stockResult.errors.join('\n  - ')}`);
            err.code = 'STOCK_NOT_AVAILABLE';
            err.details = stockResult.errors;
            throw err;
        }

        // 2. Crea ordine logico
        const reservationId = `RES-${uuidv4().substring(0, 8).toUpperCase()}`;
        const totalAmount = stockResult.details.reduce((sum, item) => sum + (item.price * item.requestedQuantity), 0);

        const reservation = {
            orderId: reservationId,
            status: ORDER_STATUS.PENDING_MANUAL,
            shopifyOrderId: orderData.shopifyOrderId,
            createdAt: new Date().toISOString(),
            totalAmount: totalAmount.toFixed(2),
            currency: 'EUR',
            items: stockResult.details.map(d => ({
                sku: d.sku,
                name: d.name,
                sizeEU: d.size,
                quantity: d.requestedQuantity,
                price: d.price,
                supplierVariantId: d.supplierVariantId,
            })),
            shippingAddress: orderData.shippingAddress,
            notes: 'ORDINE NON INVIATO A TURUM. Procedere manualmente sul sito b2b.supplier-b-api.example.com',
            trackingUrl: null, // Sarà aggiunto manualmente post-processo
        };

        console.log(`[Supplier B Reservation] ✓ Prenotazione logica creata: ${reservationId} (da processare manualmente)`);

        return reservation;
    }

    /**
     * Recupera lo stato (statico) di una reservation.
     * In futuro potrebbe leggere da un DB locale.
     */
    async getOrderStatus(orderId) {
        // Se è una reservation nostra
        if (typeof orderId === 'string' && orderId.startsWith('RES-')) {
            return {
                orderId,
                status: ORDER_STATUS.PENDING_MANUAL,
                trackingUrl: null,
                notes: 'Attendere elaborazione manuale',
            };
        }

        throw new Error(`Ordine Supplier B sconosciuto o non supportato: ${orderId}`);
    }
}

module.exports = { SupplierBOrderHandler, ORDER_STATUS };
