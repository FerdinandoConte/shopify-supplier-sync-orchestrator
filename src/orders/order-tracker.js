/**
 * OrderTracker — Sincronizza lo stato delle spedizioni dai fornitori a Shopify.
 * 
 * Flusso:
 * 1. Recupera ordini Shopify aperti ("unfulfilled").
 * 2. Per ogni ordine, cerca ID fornitore nei note_attributes (supplier_order_id_xxx).
 * 3. Interroga il fornitore (JKN o Turum) per lo stato.
 * 4. Se SHIPPED:
 *    - Crea Fulfillment su Shopify (con tracking number).
 *    - Invia notifica (opzionale/automatica via Shopify).
 * 5. Se CANCELLED:
 *    - Tagga l'ordine su Shopify come `cancelled_by_supplier`.
 */

class OrderTracker {
    /**
     * @param {object} dependencies
     * @param {import('../suppliers/supplier-a')} dependencies.supplier_a
     * @param {import('../suppliers/supplier-b')} dependencies.supplier_b
     * @param {import('../shopify-api')} dependencies.shopify
     */
    constructor({ supplier_a, supplier_b, jkn, turum, shopify }) {
        this.supplier_a = supplier_a || jkn;
        this.supplier_b = supplier_b || turum;
        this.shopify = shopify;
    }

    /**
     * Esegue il ciclo di aggiornamento.
     * @returns {Promise<{checked: number, fulfilled: number, errors: Array}>}
     */
    async syncOrderStatuses() {
        console.log('[OrderTracker] Starting sync...');
        const stats = { checked: 0, fulfilled: 0, errors: [] };

        // 1. Fetch Open Orders
        let openOrders = [];
        try {
            openOrders = await this.shopify.getOpenOrders({ limit: 50 }); // chunk to avoid timeout
        } catch (e) {
            console.error('[OrderTracker] Fetch failed:', e.message);
            return stats;
        }

        console.log(`[OrderTracker] Checking ${openOrders.length} open orders...`);

        // 2. Process each order
        for (const order of openOrders) {
            try {
                const processed = await this._processOrder(order);
                stats.checked++;
                if (processed) stats.fulfilled++;
            } catch (e) {
                console.error(`[OrderTracker] Error creating fulfillment for #${order.order_number}:`, e.message);
                stats.errors.push(`#${order.order_number}: ${e.message}`);
            }
        }

        console.log(`[OrderTracker] Sync complete. Fulfilled: ${stats.fulfilled}/${stats.checked}`);
        return stats;
    }

    async _processOrder(order) {
        // Estrai Supplier IDs dai note attributes
        const jknId = this._getAttribute(order, 'supplier_order_id_jkn');
        const turumId = this._getAttribute(order, 'supplier_order_id_turum');

        if (!jknId && !turumId) {
            // Not a dropshipping order or manually handled
            return false;
        }

        let isFullyShipped = true; // Assume true, invalidate if any part not shipped
        let trackingUpdates = []; // { tracking_number, tracking_company }

        // --- CHECK JKN ---
        if (jknId) {
            const status = await this._checkSupplierStatus(this.supplier_a, jknId);
            if (status.isShipped) {
                if (status.trackingNumber) {
                    trackingUpdates.push({
                        tracking_number: status.trackingNumber,
                        tracking_company: 'GLS' // JKN usa GLS spesso? O generic?
                    });
                }
            } else {
                isFullyShipped = false;
            }

            if (status.isCancelled) {
                await this.shopify.updateOrder(order.id, { tags: `${order.tags || ''}, cancelled_by_jkn` });
            }
        }

        // --- CHECK TURUM ---
        if (turumId) {
            // Turum (Res) è manuale per ora, ma supportiamo check se qualcuno inserisce tracking
            // o se aggiorniamo logica in futuro.
            // Per ora OrderHandler.getOrderStatus ritorna PENDING_MANUAL statico.
            // Se l'operatore umano ha aggiornato la reservation "Logica" (non abbiamo DB locale persistente ancora),
            // non possiamo saperlo.
            // Turum: nessuna API ordine → status rimane PENDING_MANUAL (check email manuale)
            isFullyShipped = false; // Turum manual requires human to fulfill on Shopify directly usually.
        }

        // Sync Fulfillment to Shopify
        if (isFullyShipped && trackingUpdates.length > 0) {
            // Check if already fulfilled (prevent duplicates)
            if (order.fulfillment_status === 'fulfilled') return false;

            // Create Fulfillment
            // Usiamo il primo tracking number trovato per semplicità (o multipli se API supporta)
            // Shopify createFulfillment supporta 1 tracking per request, o array?
            // V2 supporta tracking_info object single.

            const mainTracking = trackingUpdates[0];

            await this.shopify.createFulfillment({
                order_id: order.id,
                tracking_number: mainTracking.tracking_number,
                tracking_company: mainTracking.tracking_company,
                location_id: null // Let Shopify decide
            });

            return true;
        }

        return false;
    }

    _getAttribute(order, key) {
        if (!order.note_attributes) return null;
        const attr = order.note_attributes.find(a => a.name === key);
        return attr ? attr.value : null;
    }

    async _checkSupplierStatus(supplier, orderId) {
        try {
            const info = await supplier.getOrderStatus(orderId);

            // Normalize status
            // JKN: 'shipped', 'cancelled'
            // Turum: 'PENDING_MANUAL'

            const s = (info.status || '').toLowerCase();
            const isShipped = s === 'shipped' || s === 'completed'; // completed could mean delivered
            const isCancelled = s === 'cancelled' || s === 'failed';

            return {
                isShipped,
                isCancelled,
                trackingNumber: info.tracking_url || info.tracking_number || null // JKN ritorna tracking_url spesso
            };

        } catch (e) {
            console.warn(`[OrderTracker] Check status failed for ${supplier.name} #${orderId}: ${e.message}`);
            return { isShipped: false, isCancelled: false };
        }
    }
}


// ─── CLI Entry Point ────────────────────────────────────────

if (require.main === module) {
    const { config } = require('../config');
    const SupplierA = require('../suppliers/supplier-a');
    const SupplierB = require('../suppliers/supplier-b');
    const ShopifyAPI = require('../shopify-api');

    // Init dependencies
    const supplier_a = new SupplierA(config.suppliers.supplier_a);
    const supplier_b = new SupplierB(config.suppliers.supplier_b);
    const shopify = new ShopifyAPI();

    const tracker = new OrderTracker({ supplier_a, supplier_b, shopify });

    tracker.syncOrderStatuses()
        .then(stats => {
            console.log('✅ Tracker finished:', stats);
            process.exit(0);
        })
        .catch(err => {
            console.error('❌ Tracker failed:', err.message);
            process.exit(1);
        });
}

module.exports = OrderTracker;

