/**
 * Test Story 4.1 — JKN Order Handler
 * 
 * Verifica:
 * 
 * UNIT TESTS (mock HTTP):
 *  1. SupplierAOrderHandler si istanzia correttamente
 *  2. buildOrderPayload() genera payload valido con billing da config
 *  3. Validazione: errore se items vuoto
 *  4. Validazione: errore se address incompleto
 *  5. Validazione: errore se manca email e phone
 *  6. Idempotency key generata correttamente
 *  7. Idempotency key null senza shopifyOrderId
 *  8. Normalizzazione response create → formato standard
 *  9. Error handling: MOQ non raggiunto (400)
 * 10. Error handling: size_entry_not_found (422)
 * 11. Error handling: errore generico HTTP
 * 12. SupplierA.orderHandler lazy init
 * 
 * INTEGRATION TESTS (live API, debug mode):
 * 13. getMetadata() ritorna MOQ reale
 * 14. listOrders() ritorna lista ordini
 * 15. createOrder() in debug mode (se prodotti disponibili)
 */

const { config } = require('../src/config');
const { SupplierAOrderHandler, ORDER_STATUS: _ORDER_STATUS } = require('../src/orders/supplier-a-order-handler');
const SupplierA = require('../src/suppliers/supplier-a');

// === Mock Helpers =========================================================

/** Crea un mock axios client con risposte programmate */
function createMockClient(responses = {}) {
    const client = {
        _responses: responses,
        post: async (url, _data, _opts) => {
            const key = `POST ${url}`;
            if (client._responses[key]?.error) {
                throw client._responses[key].error;
            }
            return client._responses[key] || { data: {}, headers: {} };
        },
        get: async (url, _opts) => {
            const key = `GET ${url}`;
            if (client._responses[key]?.error) {
                throw client._responses[key].error;
            }
            return client._responses[key] || { data: {}, headers: {} };
        },
    };
    return client;
}

/** Risposta mock per /orders/create */
function mockCreateResponse(overrides = {}) {
    return {
        data: {
            pk: 'order-uuid-123',
            status: 'PENDING',
            comment: 'Shopify Order #1001',
            created_at: '2026-02-19T15:00:00Z',
            total_amount: '120.00',
            items_total_amount: '110.00',
            items_total_with_discount: '110.00',
            shipping_cost: '10.00',
            currency: 'EUR',
            free_shipping_qualified: false,
            promo_code_type: null,
            promo_code_discount_amount: null,
            tracking_url: null,
            invoices: [],
            items: [
                {
                    pk: 'item-uuid-1',
                    product_name: 'Nike Air Max 1',
                    sku: 'FZ5808-015',
                    ean: '1234567890123',
                    size_eu: '42',
                    size_us: '8.5',
                    quantity: 1,
                    price_at_order_time: '55.00',
                    currency_at_order_time: 'EUR',
                    brand_name: 'Nike',
                    type_name: 'Shoes',
                    gender: 'MEN',
                    category_name: 'Running Shoes',
                    line_name: null,
                    image_url: 'https://example.com/img.jpg',
                    size_entry_pk: 'size-uuid-1',
                },
            ],
            shipping_address: {
                full_name: 'Mario Rossi',
                company_name: null,
                city: 'Roma',
                street: 'Via Roma 1',
                zip_code: '00100',
                country: 'IT',
                email: 'mario@example.com',
                phone: null,
            },
            billing_address: {
                company_name: 'Your Company Name',
                full_name: 'Your Company Name',
                vat_id: 'IT00000000000',
                city: 'Your City',
                street: 'Your Street Address',
                zip_code: '00000',
                country: 'IT',
            },
            ...overrides,
        },
        headers: {
            'x-idempotency-status': 'new',
        },
    };
}

/** Dati ordine di test validi */
function validOrderData() {
    return {
        shippingAddress: {
            fullName: 'Mario Rossi',
            street: 'Via Roma 1',
            city: 'Roma',
            zipCode: '00100',
            country: 'IT',
            email: 'mario@example.com',
        },
        items: [
            { supplierVariantId: 'size-uuid-1', quantity: 1 },
        ],
        shopifyOrderId: '1001',
    };
}

// === Test Runner ===========================================================

async function runTests() {
    let passed = 0;
    let failed = 0;

    function test(name, fn) {
        try {
            fn();
            console.log(`  ✅ ${name}`);
            passed++;
        } catch (e) {
            console.log(`  ❌ ${name}: ${e.message}`);
            failed++;
        }
    }

    async function testAsync(name, fn) {
        try {
            await fn();
            console.log(`  ✅ ${name}`);
            passed++;
        } catch (e) {
            console.log(`  ❌ ${name}: ${e.message}`);
            failed++;
        }
    }

    // ======================================================================
    // UNIT TESTS
    // ======================================================================

    console.log('\n🏗️  1. ISTANZA');

    test('SupplierAOrderHandler si istanzia correttamente', () => {
        const client = createMockClient();
        const handler = new SupplierAOrderHandler(client);
        if (!handler.client) throw new Error('client mancante');
    });

    test('SupplierAOrderHandler senza client lancia errore', () => {
        try {
            new SupplierAOrderHandler(null);
            throw new Error('Dovrebbe lanciare errore');
        } catch (e) {
            if (!e.message.includes('axios client richiesto')) {
                throw new Error(`Messaggio errato: ${e.message}`);
            }
        }
    });

    // ── Payload ──────────────────────────────────────────────

    console.log('\n📦 2. PAYLOAD BUILDING');

    test('buildOrderPayload() genera billing da config', () => {
        const client = createMockClient();
        const handler = new SupplierAOrderHandler(client);
        const payload = handler.buildOrderPayload(validOrderData());

        // Billing deve venire da config.billing
        if (payload.billing_address.company_name !== config.billing.companyName) {
            throw new Error(`company_name: ${payload.billing_address.company_name} !== ${config.billing.companyName}`);
        }
        if (payload.billing_address.vat_id !== config.billing.vatId) {
            throw new Error(`vat_id: ${payload.billing_address.vat_id}`);
        }
        if (payload.billing_address.country !== config.billing.country) {
            throw new Error(`country: ${payload.billing_address.country}`);
        }
    });

    test('buildOrderPayload() mappa shipping address correttamente', () => {
        const client = createMockClient();
        const handler = new SupplierAOrderHandler(client);
        const payload = handler.buildOrderPayload(validOrderData());

        if (payload.shipping_address.full_name !== 'Mario Rossi') {
            throw new Error(`full_name: ${payload.shipping_address.full_name}`);
        }
        if (payload.shipping_address.city !== 'Roma') {
            throw new Error(`city: ${payload.shipping_address.city}`);
        }
        if (payload.shipping_address.country !== 'IT') {
            throw new Error(`country: ${payload.shipping_address.country}`);
        }
    });

    test('buildOrderPayload() mappa items correttamente', () => {
        const client = createMockClient();
        const handler = new SupplierAOrderHandler(client);
        const payload = handler.buildOrderPayload(validOrderData());

        if (payload.items.length !== 1) throw new Error(`items.length: ${payload.items.length}`);
        if (payload.items[0].size_entry_pk !== 'size-uuid-1') {
            throw new Error(`size_entry_pk: ${payload.items[0].size_entry_pk}`);
        }
        if (payload.items[0].quantity !== 1) {
            throw new Error(`quantity: ${payload.items[0].quantity}`);
        }
    });

    test('buildOrderPayload() include comment con shopifyOrderId', () => {
        const client = createMockClient();
        const handler = new SupplierAOrderHandler(client);
        const payload = handler.buildOrderPayload(validOrderData());

        if (!payload.comment || !payload.comment.includes('1001')) {
            throw new Error(`comment: ${payload.comment}`);
        }
    });

    // ── Idempotency ─────────────────────────────────────────

    console.log('\n🔑 3. IDEMPOTENCY');

    test('Idempotency key generata con shopifyOrderId', () => {
        const client = createMockClient();
        const handler = new SupplierAOrderHandler(client);
        const key = handler.buildIdempotencyKey('1001');
        if (key !== 'shopify-1001') throw new Error(`key: ${key}`);
    });

    test('Idempotency key null senza shopifyOrderId', () => {
        const client = createMockClient();
        const handler = new SupplierAOrderHandler(client);
        const key = handler.buildIdempotencyKey(undefined);
        if (key !== null) throw new Error(`key: ${key}`);
    });

    // ── Validazione ─────────────────────────────────────────

    console.log('\n🔍 4. VALIDAZIONE');

    test('Validazione: errore se items vuoto', () => {
        const client = createMockClient();
        const handler = new SupplierAOrderHandler(client);
        try {
            handler.validateOrderData({
                shippingAddress: validOrderData().shippingAddress,
                items: [],
            });
            throw new Error('Dovrebbe lanciare errore');
        } catch (e) {
            if (e.code !== 'VALIDATION_ERROR') throw new Error(`code: ${e.code}`);
            if (!e.message.includes('almeno un articolo')) throw new Error(`msg: ${e.message}`);
        }
    });

    test('Validazione: errore se address incompleto', () => {
        const client = createMockClient();
        const handler = new SupplierAOrderHandler(client);
        try {
            handler.validateOrderData({
                shippingAddress: { fullName: 'Test' }, // manca city, street, etc.
                items: [{ supplierVariantId: 'x', quantity: 1 }],
            });
            throw new Error('Dovrebbe lanciare errore');
        } catch (e) {
            if (e.code !== 'VALIDATION_ERROR') throw new Error(`code: ${e.code}`);
            if (!e.message.includes('street')) throw new Error(`msg: ${e.message}`);
        }
    });

    test('Validazione: errore se manca email e phone', () => {
        const client = createMockClient();
        const handler = new SupplierAOrderHandler(client);
        try {
            handler.validateOrderData({
                shippingAddress: {
                    fullName: 'Test',
                    street: 'Via X',
                    city: 'Roma',
                    zipCode: '00100',
                    country: 'IT',
                    // no email, no phone
                },
                items: [{ supplierVariantId: 'x', quantity: 1 }],
            });
            throw new Error('Dovrebbe lanciare errore');
        } catch (e) {
            if (!e.message.includes('email o phone')) throw new Error(`msg: ${e.message}`);
        }
    });

    // ── Normalizzazione ─────────────────────────────────────

    console.log('\n🔄 5. NORMALIZZAZIONE');

    test('normalizeOrderDetails() mappa tutti i campi', () => {
        const client = createMockClient();
        const handler = new SupplierAOrderHandler(client);
        const raw = mockCreateResponse().data;
        const normalized = handler.normalizeOrderDetails(raw);

        if (normalized.orderId !== 'order-uuid-123') throw new Error(`orderId: ${normalized.orderId}`);
        if (normalized.status !== 'PENDING') throw new Error(`status: ${normalized.status}`);
        if (normalized.totalAmount !== '120.00') throw new Error(`totalAmount: ${normalized.totalAmount}`);
        if (normalized.currency !== 'EUR') throw new Error(`currency: ${normalized.currency}`);
        if (normalized.items.length !== 1) throw new Error(`items.length: ${normalized.items.length}`);
        if (normalized.items[0].sku !== 'FZ5808-015') throw new Error(`item sku: ${normalized.items[0].sku}`);
        if (normalized.items[0].sizeEU !== '42') throw new Error(`item sizeEU: ${normalized.items[0].sizeEU}`);
        if (normalized.shippingAddress.fullName !== 'Mario Rossi') throw new Error(`shipping name: ${normalized.shippingAddress.fullName}`);
        if (normalized.billingAddress.vatId !== 'IT00000000000') throw new Error(`billing vat: ${normalized.billingAddress.vatId}`);
    });

    // ── Error Handling ──────────────────────────────────────

    console.log('\n⚠️  6. ERROR HANDLING');

    await testAsync('Error: MOQ ordine non raggiunto (400)', async () => {
        const mockClient = createMockClient({
            'POST /orders/create': {
                error: {
                    response: {
                        status: 400,
                        data: {
                            detail: 'order_minimum_order_quantity_not_met',
                            context: { required_moq: 3, total_order_quantity: 1 },
                        },
                    },
                },
            },
        });
        const handler = new SupplierAOrderHandler(mockClient);
        try {
            await handler.createOrder(validOrderData());
            throw new Error('Dovrebbe lanciare errore');
        } catch (e) {
            if (e.code !== 'ORDER_MOQ_NOT_MET') throw new Error(`code: ${e.code}`);
            if (!e.message.includes('MOQ ordine')) throw new Error(`msg: ${e.message}`);
        }
    });

    await testAsync('Error: size_entry_not_found (422)', async () => {
        const mockClient = createMockClient({
            'POST /orders/create': {
                error: {
                    response: {
                        status: 422,
                        data: {
                            detail: 'invalid_items_payload',
                            context: [
                                { idx: 0, detail: 'size_entry_not_found' },
                            ],
                        },
                    },
                },
            },
        });
        const handler = new SupplierAOrderHandler(mockClient);
        try {
            await handler.createOrder(validOrderData());
            throw new Error('Dovrebbe lanciare errore');
        } catch (e) {
            if (e.code !== 'INVALID_ITEMS_PAYLOAD') throw new Error(`code: ${e.code}`);
            if (!e.message.includes('size_entry_not_found')) throw new Error(`msg: ${e.message}`);
        }
    });

    await testAsync('Error: errore generico HTTP 500', async () => {
        const mockClient = createMockClient({
            'POST /orders/create': {
                error: {
                    response: {
                        status: 500,
                        data: { error: 'Internal server error' },
                    },
                },
            },
        });
        const handler = new SupplierAOrderHandler(mockClient);
        try {
            await handler.createOrder(validOrderData());
            throw new Error('Dovrebbe lanciare errore');
        } catch (e) {
            if (e.code !== 'JKN_API_ERROR') throw new Error(`code: ${e.code}`);
            if (e.httpStatus !== 500) throw new Error(`httpStatus: ${e.httpStatus}`);
        }
    });

    // ── SupplierA Integration ──────────────────────────────

    console.log('\n🔗 7. JKNSUPPLIER INTEGRATION');

    test('SupplierA.orderHandler lazy init', () => {
        const jkn = new SupplierA(config.suppliers.supplier_a);
        // Prima dell'accesso, _orderHandler è null
        if (jkn._orderHandler !== null) throw new Error('_orderHandler non è null inizialmente');
        // Dopo l'accesso, viene istanziato
        const handler = jkn.orderHandler;
        if (!(handler instanceof SupplierAOrderHandler)) throw new Error('Non è SupplierAOrderHandler');
        // Accesso successivo ritorna lo stesso oggetto
        if (jkn.orderHandler !== handler) throw new Error('Non ritorna stesso handler');
    });

    // ======================================================================
    // INTEGRATION TESTS (live API, debug mode)
    // ======================================================================

    console.log('\n🌐 INTEGRATION TESTS (JKN API live, debug mode)');
    console.log('─'.repeat(50));

    const jkn = new SupplierA(config.suppliers.supplier_a);
    const handler = jkn.orderHandler;

    await testAsync('getMetadata() ritorna MOQ ordine', async () => {
        const meta = await handler.getMetadata();
        if (typeof meta.orderMoq !== 'number') throw new Error(`orderMoq non è un numero: ${meta.orderMoq}`);
        console.log(`      → MOQ ordine globale: ${meta.orderMoq}`);
    });

    await testAsync('listOrders() ritorna lista ordini', async () => {
        const result = await handler.listOrders({ pageSize: 5 });
        if (!Array.isArray(result.orders)) throw new Error('orders non è un array');
        if (typeof result.totalCount !== 'number') throw new Error(`totalCount: ${result.totalCount}`);
        console.log(`      → ${result.orders.length} ordini (${result.totalCount} totali)`);
        if (result.orders.length > 0) {
            const o = result.orders[0];
            console.log(`      → Ultimo: ${o.orderId} — ${o.status} — €${o.totalAmount}`);
        }
    });

    // Test createOrder in debug mode — usiamo un prodotto reale
    await testAsync('createOrder() in debug mode con prodotto reale', async () => {
        // 1. Fetch un prodotto con stock disponibile
        console.log('      Fetching prodotto di test...');
        const products = await jkn.fetchProducts({ maxPages: 1, pageSize: 5 });

        // Trova un prodotto con almeno una variante in stock
        let testVariantId = null;
        let testProductName = null;
        for (const p of products) {
            for (const v of p.variants) {
                if (v.quantity > 0 && v.supplierVariantId) {
                    testVariantId = v.supplierVariantId;
                    testProductName = `${p.brand} ${p.name} (EU ${v.sizeEU})`;
                    break;
                }
            }
            if (testVariantId) break;
        }

        if (!testVariantId) {
            console.log('      ⚠ Nessun prodotto con stock disponibile, skip');
            return;
        }

        console.log(`      Prodotto test: ${testProductName}`);
        console.log(`      Variant ID: ${testVariantId}`);

        // 2. Crea ordine di test
        try {
            const order = await handler.createOrder({
                shippingAddress: {
                    fullName: 'Test Debug Order',
                    street: 'Via Test 1',
                    city: 'Roma',
                    zipCode: '00100',
                    country: 'IT',
                    email: 'test@truecop.it',
                },
                items: [
                    { supplierVariantId: testVariantId, quantity: 1 },
                ],
                shopifyOrderId: `test-debug-${Date.now()}`,
            });

            if (!order.orderId) throw new Error('orderId mancante nella risposta');
            if (!order.status) throw new Error('status mancante');
            console.log(`      → Ordine: ${order.orderId}`);
            console.log(`      → Status: ${order.status}`);
            console.log(`      → Totale: €${order.totalAmount} ${order.currency}`);
            console.log(`      → Items: ${order.items.length}`);
            if (order.isDuplicate) {
                console.log(`      → ⚠ Ordine duplicato (idempotency hit)`);
            }

            // 3. Verifica stato tramite getOrderStatus
            const status = await handler.getOrderStatus(order.orderId);
            if (status.orderId !== order.orderId) throw new Error('orderId mismatch nel status check');
            console.log(`      → Status check: ${status.status} ✓`);

        } catch (e) {
            // Se MOQ non raggiunto è ok in debug mode — documentiamolo
            if (e.code === 'ORDER_MOQ_NOT_MET' || e.code === 'OFFER_MOQ_NOT_MET') {
                console.log(`      ⚠ MOQ non raggiunto (atteso in debug): ${e.message}`);
                // Non falliamo il test — il MOQ è una regola business valida
                return;
            }
            throw e;
        }
    });

    // ======================================================================
    // RISULTATI
    // ======================================================================

    console.log(`\n${'='.repeat(50)}`);
    console.log(`✅ Passati: ${passed}  ❌ Falliti: ${failed}  (${passed + failed} totali)`);
    console.log(`${'='.repeat(50)}\n`);

    if (failed > 0) process.exit(1);
}

runTests().catch(e => {
    console.error('Test crash:', e);
    process.exit(1);
});
