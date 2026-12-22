/**
 * OrderRouter — Decide a quale fornitore inviare un ordine Shopify.
 * 
 * Logica:
 * 1. Analizza i line_items dell'ordine.
 * 2. Per ogni item, identifica il fornitore (via tag o check stock live).
 * 3. Raggruppa gli item per fornitore.
 * 4. Crea gli ordini/reservation sui rispettivi fornitori.
 * 5. Restituisce il report del routing (successi, fallimenti, split).
 */

const { config: _config } = require('../config');

class OrderRouter {
    /**
     * @param {object} dependencies
     * @param {import('../suppliers/supplier-a')} dependencies.supplier_a
     * @param {import('../suppliers/supplier-b')} dependencies.supplier_b
     * @param {import('../shopify-api')} dependencies.shopify
         */
    constructor({ supplier_a, supplier_b, jkn, turum, shopify, notifier }) {
        this.supplier_a = supplier_a || jkn;
        this.supplier_b = supplier_b || turum;
        this.shopify = shopify;
        this.notifier = notifier;
    }

    /**
     * Processa un ordine Shopify e lo instrada.
     * 
     * @param {object} shopifyOrder - Oggetto ordine da webhook o API
     * @returns {Promise<object>} Report instradamento
     */
    async routeOrder(shopifyOrder) {
        console.log(`[OrderRouter] Processing Order #${shopifyOrder.order_number} (${shopifyOrder.id})`);

        const routingPlan = {
            supplier_a: [],
            supplier_b: [],
            unassigned: [] // Item che non siamo riusciti ad assegnare
        };

        const shippingAddress = this._parseAddress(shopifyOrder.shipping_address);
        if (!shippingAddress) {
            throw new Error('Indirizzo di spedizione mancante o incompleto');
        }

        // 1. Assegnazione fornitore per ogni item
        for (const item of shopifyOrder.line_items) {
            const assignment = await this._assignSupplier(item);

            if (assignment.supplier === 'supplier_a') {
                routingPlan.supplier_a.push(assignment.payload);
            } else if (assignment.supplier === 'supplier_b') {
                routingPlan.supplier_b.push(assignment.payload);
            } else {
                routingPlan.unassigned.push({
                    sku: item.sku,
                    reason: assignment.reason
                });
            }
        }

        // 2. Esecuzione ordini
        const results = {
            shopifyOrderId: shopifyOrder.name, // Usiamo #1001 per leggibilità
            jkn: null,
            turum: null,
            errors: [],
            unassigned: routingPlan.unassigned
        };

        // --- Execute JKN ---
        if (routingPlan.supplier_a.length > 0) {
            try {
                console.log(`[OrderRouter] Sending ${routingPlan.supplier_a.length} items to JKN...`);

                const jknOrder = await this.supplier_a.createOrder({
                    shippingAddress,
                    items: routingPlan.supplier_a,
                    shopifyOrderId: shopifyOrder.name
                });

                results.jkn = {
                    status: 'SUCCESS',
                    supplierOrderId: jknOrder.pk || jknOrder.id,
                    items: routingPlan.supplier_a.length
                };

            } catch (err) {
                console.error('[OrderRouter] JKN Order Failed:', err.message);
                results.jkn = { status: 'FAILED', error: err.message };
                results.errors.push(`JKN: ${err.message}`);
                // Decisione: NO fallback automatico su Turum per semplicità
            }
        }

        // --- Execute Turum ---
        if (routingPlan.supplier_b.length > 0) {
            try {
                console.log(`[OrderRouter] Sending ${routingPlan.supplier_b.length} items to Turum (Reservation)...`);

                const turumOrder = await this.supplier_b.createOrder({
                    shippingAddress,
                    items: routingPlan.supplier_b,
                    shopifyOrderId: shopifyOrder.name
                });

                results.turum = {
                    status: 'SUCCESS',
                    supplierOrderId: turumOrder.orderId, // RES-xxx
                    items: routingPlan.supplier_b.length
                };

            } catch (err) {
                console.error('[OrderRouter] Turum Order Failed:', err.message);
                results.turum = { status: 'FAILED', error: err.message };
                results.errors.push(`Turum: ${err.message}`);
            }
        }

        // 3. Tagging su Shopify
        await this._tagShopifyOrder(shopifyOrder.id, results);

        // 4. Notifications (non-blocking)
        if (this.notifier) {
            try {
                await this.notifier.sendOrderAlert(results);
            } catch (err) {
                console.warn('[OrderRouter] Notification failed (non-blocking):', err.message);
            }
        }

        return results;
    }

    /**
     * Decide il fornitore per un singolo item.
     * Logica: Tag Prodotto > Preferred Supplier > Prezzo migliore > OOS
     * 
     * @param {object} lineItem - Shopify line_item
     * @returns {Promise<{supplier: string|null, payload?: object, reason?: string}>}
     */
    async _assignSupplier(lineItem) {
        // 1. Tag info dal prodotto Shopify
        let tags = '';
        try {
            const prod = await this.shopify.getProduct(lineItem.product_id);
            tags = prod.tags;
        } catch (_e) { /* ignore - use fallback */ }

        const preferred = this._getGenericSupplierFromTags(tags);

        // 2. Dati Item
        // SKU = lineItem.sku (es 'JH123'), Size = lineItem.variant_title (es '42')
        const cleanSku = lineItem.sku;
        const sizeName = lineItem.variant_title;
        const qty = lineItem.quantity;

        // Helper: cerca variante nel catalogo di un fornitore
        const search = async (sup) => {
            try {
                const products = await sup.fetchProducts();

                for (const p of products) {
                    // Match SKU (case insensitive)
                    if (p.sku.toLowerCase() === cleanSku.toLowerCase()) {
                        // Match Size: v.sizeEU vs sizeName dal line_item Shopify
                        const variant = p.variants.find(v => {
                            if (v.quantity < qty) return false;
                            return String(v.sizeEU) === String(sizeName) ||
                                v.size === sizeName;
                        });

                        if (variant) {
                            return {
                                supplierVariantId: variant.supplierVariantId,
                                price: p.price,
                                size_entry_pk: variant.supplierVariantId
                            };
                        }
                    }
                }
            } catch (e) {
                console.warn(`[OrderRouter] Search error for ${cleanSku} in ${sup.name}: ${e.message}`);
            }
            return null;
        };

        let jknOpt = null;
        let turumOpt = null;

        // Check Preferred Supplier First
        if (preferred === 'supplier_a') {
            jknOpt = await search(this.supplier_a);
            if (jknOpt) return { supplier: 'supplier_a', payload: { ...jknOpt, quantity: qty } };
            console.log('[OrderRouter] JKN preferred but OOS/Not Found. Fallback...');
        }
        if (preferred === 'supplier_b') {
            turumOpt = await search(this.supplier_b);
            if (turumOpt) return { supplier: 'supplier_b', payload: { ...turumOpt, quantity: qty } };
            console.log('[OrderRouter] Turum preferred but OOS/Not Found. Fallback...');
        }

        // Fallback: Check All
        if (!jknOpt) jknOpt = await search(this.supplier_a);
        if (!turumOpt) turumOpt = await search(this.supplier_b);

        if (jknOpt && turumOpt) {
            // Price Compare — cheapest wins
            return (jknOpt.price <= turumOpt.price)
                ? { supplier: 'supplier_a', payload: { ...jknOpt, quantity: qty } }
                : { supplier: 'supplier_b', payload: { ...turumOpt, quantity: qty } };
        }

        if (jknOpt) return { supplier: 'supplier_a', payload: { ...jknOpt, quantity: qty } };
        if (turumOpt) return { supplier: 'supplier_b', payload: { ...turumOpt, quantity: qty } };

        return { supplier: null, reason: `OOS: SKU ${cleanSku} Size ${sizeName}` };
    }

    /**
     * Parsa i tag string per trovare `supplier:name`.
     */
    _getGenericSupplierFromTags(tags) {
        if (!tags) return null;
        if (tags.includes('supplier:jkn')) return 'supplier_a';
        if (tags.includes('supplier:turum')) return 'supplier_b';
        return null;
    }

    /**
     * Analizza indirizzo da formato Shopify a formato interno nostro.
     */
    _parseAddress(shopifyAddr) {
        if (!shopifyAddr) return null;
        return {
            fullName: shopifyAddr.name || `${shopifyAddr.first_name} ${shopifyAddr.last_name}`,
            street: shopifyAddr.address1,
            city: shopifyAddr.city,
            zipCode: shopifyAddr.zip,
            country: shopifyAddr.country_code,
            phone: shopifyAddr.phone,
            email: null // Nell'ordine root, non nell'address
        };
    }

    /**
     * Aggiorna tags e note_attributes su Shopify per tracciabilità.
     * Fa fetch-merge-update per non sovrascrivere dati esistenti.
     */
    async _tagShopifyOrder(orderId, results) {
        const tags = [];
        const noteAttributes = [];

        if (results.jkn?.status === 'SUCCESS') {
            tags.push('routed:jkn');
            noteAttributes.push({ name: 'supplier_order_id_jkn', value: String(results.jkn.supplierOrderId) });
        }

        if (results.turum?.status === 'SUCCESS') {
            tags.push('routed:turum');
            noteAttributes.push({ name: 'supplier_order_id_turum', value: String(results.turum.supplierOrderId) });
        }

        if (results.errors.length > 0) tags.push('routing_error');
        if (results.jkn && results.turum) tags.push('routed:split');

        if (tags.length > 0 || noteAttributes.length > 0) {
            try {
                console.log(`[OrderRouter] Updating Order ${orderId} on Shopify...`);

                // Fetch existing tags/attrs to merge (non-destructive update)
                let existingTags = '';
                let existingAttrs = [];

                try {
                    const res = await this.shopify._request('get', `/orders/${orderId}.json`);
                    existingTags = res.data.order.tags || '';
                    existingAttrs = res.data.order.note_attributes || [];
                } catch (e) {
                    console.warn(`[OrderRouter] Fetch order for tags failed: ${e.message}`);
                }

                const newTags = [...new Set([...existingTags.split(',').map(t => t.trim()).filter(Boolean), ...tags])].join(', ');

                // Merge attributes
                const newAttrs = [...existingAttrs];
                for (const attr of noteAttributes) {
                    const idx = newAttrs.findIndex(a => a.name === attr.name);
                    if (idx >= 0) newAttrs[idx] = attr;
                    else newAttrs.push(attr);
                }

                await this.shopify.updateOrder(orderId, {
                    tags: newTags,
                    note_attributes: newAttrs
                });

            } catch (e) {
                console.warn('[OrderRouter] Failed to tag order:', e.message);
            }
        }
    }
}

module.exports = OrderRouter;
