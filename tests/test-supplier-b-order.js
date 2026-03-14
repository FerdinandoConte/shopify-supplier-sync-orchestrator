/**
 * Test Story 4.2 — Turum Order Handler (Reservations)
 * 
 * Verifica:
 * 
 * UNIT TESTS (Mock Supplier):
 *  1. SupplierBOrderHandler si istanzia correttamente
 *  2. checkStock() conferma stock disponibile (mock list)
 *  3. checkStock() lancia errore se stock insufficiente
 *  4. checkStock() lancia errore se variante non trovata
 *  5. checkStock() rileva variazione prezzo (warning)
 *  6. createReservation() crea ordine PENDING_MANUAL corretto
 *  7. createReservation() fallisce se checkStock fallisce
 *  8. getOrderStatus() ritorna PENDING_MANUAL per RES-xxx
 *  9. SupplierB delega correttamente a orderHandler
 * 
 * INTEGRATION TESTS (Live API):
 * 10. checkStock() reale su prodotto esistente (fetch dinamico)
 * 11. createReservation() reale su prodotto esistente
 */

const { config } = require('../src/config');
const { SupplierBOrderHandler, ORDER_STATUS } = require('../src/orders/supplier-b-order-handler');
const SupplierB = require('../src/suppliers/supplier-b');

// === Mock Helpers =========================================================

function createMockSupplier(products) {
    return {
        fetchProducts: async () => products,
    };
}

const MOCK_PRODUCTS = [
    {
        sku: 'TEST-SKU-1',
        name: 'Test Product 1',
        price: 100.00,
        variants: [
            {
                supplierVariantId: 'VAR-1',
                sizeEU: '42',
                quantity: 5,
            },
            {
                supplierVariantId: 'VAR-2',
                sizeEU: '43',
                quantity: 0, // Out of stock
            }
        ]
    }
];

const VALID_ORDER_DATA = {
    shippingAddress: {
        fullName: 'Mario Rossi',
        city: 'Roma',
        country: 'IT',
    },
    items: [
        { supplierVariantId: 'VAR-1', quantity: 2, expectedPrice: 100.00 },
    ],
    shopifyOrderId: 'SH-1001',
};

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

    console.log('\n🏗️  UNIT TESTS');

    test('SupplierBOrderHandler si istanzia correttamente', () => {
        const handler = new SupplierBOrderHandler({});
        if (!handler.supplier) throw new Error('supplier mancante');
    });

    await testAsync('checkStock() conferma stock disponibile', async () => {
        const mockSupplier = createMockSupplier(MOCK_PRODUCTS);
        const handler = new SupplierBOrderHandler(mockSupplier);
        const result = await handler.checkStock([
            { supplierVariantId: 'VAR-1', quantity: 2 }
        ]);
        if (!result.available) throw new Error('Available dovrebbe essere true');
        if (result.details.length !== 1) throw new Error('Dettagli errati');
        if (result.details[0].availableStock !== 5) throw new Error('Stock errato');
    });

    await testAsync('checkStock() segnala stock insufficiente', async () => {
        const mockSupplier = createMockSupplier(MOCK_PRODUCTS);
        const handler = new SupplierBOrderHandler(mockSupplier);
        const result = await handler.checkStock([
            { supplierVariantId: 'VAR-1', quantity: 10 } // richiedo 10, ho 5
        ]);
        if (result.available) throw new Error('Available dovrebbe essere false');
        if (result.errors.length === 0) throw new Error('Errori mancanti');
        if (!result.errors[0].includes('Stock insufficiente')) throw new Error(result.errors[0]);
    });

    await testAsync('checkStock() segnala variante non trovata', async () => {
        const mockSupplier = createMockSupplier(MOCK_PRODUCTS);
        const handler = new SupplierBOrderHandler(mockSupplier);
        const result = await handler.checkStock([
            { supplierVariantId: 'VAR-999', quantity: 1 }
        ]);
        if (result.available) throw new Error('Available dovrebbe essere false');
        if (!result.errors[0].includes('Variante non trovata')) throw new Error(result.errors[0]);
    });

    await testAsync('checkStock() rileva variazione prezzo', async () => {
        const mockSupplier = createMockSupplier(MOCK_PRODUCTS);
        const handler = new SupplierBOrderHandler(mockSupplier);
        const result = await handler.checkStock([
            { supplierVariantId: 'VAR-1', quantity: 1, expectedPrice: 50.00 } // attendo 50, reale 100
        ]);
        // Non blocca, ma segnala nel status
        if (!result.available) throw new Error('Stock c\'è, dovrebbe essere available');
        if (!result.details[0].status.includes('Prezzo variato')) throw new Error('Warning prezzo mancante');
    });

    await testAsync('createReservation() crea ordine PENDING_MANUAL', async () => {
        const mockSupplier = createMockSupplier(MOCK_PRODUCTS);
        const handler = new SupplierBOrderHandler(mockSupplier);

        const order = await handler.createReservation(VALID_ORDER_DATA);

        if (!order.orderId.startsWith('RES-')) throw new Error(`Id errato: ${order.orderId}`);
        if (order.status !== ORDER_STATUS.PENDING_MANUAL) throw new Error(`Status errato: ${order.status}`);
        if (order.totalAmount !== '200.00') throw new Error(`Totale errato: ${order.totalAmount}`);
        if (order.items.length !== 1) throw new Error('Items errati');
    });

    await testAsync('createReservation() fallisce se checkStock fallisce', async () => {
        const mockSupplier = createMockSupplier(MOCK_PRODUCTS);
        const handler = new SupplierBOrderHandler(mockSupplier);

        try {
            await handler.createReservation({
                ...VALID_ORDER_DATA,
                items: [{ supplierVariantId: 'VAR-2', quantity: 1 }] // Out of stock
            });
            throw new Error('Doveva fallire');
        } catch (e) {
            if (e.code !== 'STOCK_NOT_AVAILABLE') throw new Error(`Code errato: ${e.code}`);
        }
    });

    await testAsync('getOrderStatus() gestisce RES-xxx', async () => {
        const handler = new SupplierBOrderHandler({});
        const status = await handler.getOrderStatus('RES-12345');
        if (status.status !== ORDER_STATUS.PENDING_MANUAL) throw new Error(`Status: ${status.status}`);
    });

    await testAsync('SupplierB integrazione corretta', async () => {
        const supplier = new SupplierB(config.suppliers.supplier_b);
        if (!supplier.supportsOrders) throw new Error('supportsOrders deve essere true');

        const handler = supplier.orderHandler;
        if (!(handler instanceof SupplierBOrderHandler)) throw new Error('Handler non corretto');
        if (handler.supplier !== supplier) throw new Error('Riferimento circolare mancante');
    });

    // ======================================================================
    // INTEGRATION TESTS (Live API)
    // ======================================================================

    console.log('\n🌐 INTEGRATION TESTS (Live API fetch)');
    console.log('─'.repeat(50));

    const realSupplier = new SupplierB(config.suppliers.supplier_b);

    // Test solo se possiamo loggare (i.e. config presente)
    if (!config.suppliers.supplier_b.email || !config.suppliers.supplier_b.password) {
        console.log('⚠️ Skip integration tests: credenziali mancanti');
    } else {

        await testAsync('Live Check & Reservation', async () => {
            console.log('      Fetching prodotti reali...');
            const products = await realSupplier.fetchProducts({ limit: 50 }); // limit locale, fetch full ma prende primi 50

            // Trova prodotto in stock
            let targetVariant = null;
            let targetProduct = null;
            for (const p of products) {
                for (const v of p.variants) {
                    if (v.quantity > 0 && v.supplierVariantId) {
                        targetVariant = v;
                        targetProduct = p;
                        break;
                    }
                }
                if (targetVariant) break;
            }

            if (!targetVariant) {
                console.log('      ⚠️ Nessun prodotto disponibile per il test, skip');
                return;
            }

            console.log(`      Target: ${targetProduct.sku} (EU ${targetVariant.sizeEU}) - Stock: ${targetVariant.quantity}`);

            const handler = realSupplier.orderHandler;

            // 1. Check Stock
            const stockResult = await handler.checkStock([
                { supplierVariantId: targetVariant.supplierVariantId, quantity: 1 }
            ]);

            if (!stockResult.available) throw new Error(`Live check fallito: ${JSON.stringify(stockResult.errors)}`);
            console.log('      ✓ Stock check OK');

            // 2. Reservation
            const reservation = await handler.createReservation({
                shippingAddress: { fullName: 'Test Integration' },
                items: [{ supplierVariantId: targetVariant.supplierVariantId, quantity: 1 }],
                shopifyOrderId: 'TEST-LIVE-1',
            });

            console.log(`      ✓ Reservation created: ${reservation.orderId}`);
            console.log(`      ✓ Status: ${reservation.status}`);
            console.log(`      ✓ Total: €${reservation.totalAmount}`);
        });

    }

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
