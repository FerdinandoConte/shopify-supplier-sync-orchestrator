/**
 * Test Story 4.3 — Order Router
 * 
 * Verifica la logica di instradamento ordini:
 * 1. Tag Parsing (supplier:supplier_a / supplier:supplier_b)
 * 2. Fallback su stock check se tag manca o supplier OOS
 * 3. Esecuzione ordini su Supplier A (createOrder) e Supplier B (createReservation)
 * 4. Gestione errori e ordini misti (mock per ora)
 */

const OrderRouter = require('../src/orders/order-router');

// === MOCKS ================================================================

function createMockSupplier(name, products) {
    return {
        name,
        // Mock fetchProducts che ritorna l'inventario simulato
        fetchProducts: async () => products || [],
        // Spy methods
        createOrder: async (_payload) => {
            return { id: `ORDER-${name}-${Date.now()}`, status: 'SUCCESS' };
        }
    };
}

const MOCK_SUPPLIER_A_PRODUCTS = [
    {
        sku: 'NK-100',
        price: 80.00,
        variants: [
            { sizeEU: '42', quantity: 5, supplierVariantId: 'SUPPLIER_A-VAR-42' }
        ]
    }
];

const MOCK_SUPPLIER_B_PRODUCTS = [
    {
        sku: 'NK-100',
        price: 75.00, // Prezzo migliore
        variants: [
            { sizeEU: '42', quantity: 2, supplierVariantId: 'TUR-VAR-42' }
        ]
    },
    {
        sku: 'AD-200',
        price: 50.00,
        variants: [
            { sizeEU: '43', quantity: 3, supplierVariantId: 'TUR-VAR-43' }
        ]
    }
];

const MOCK_SHOPIFY = {
    // Mock getProduct per simulare i tag
    getProduct: async (id) => {
        if (id === 101) return { tags: 'supplier:supplier_a' };
        if (id === 102) return { tags: 'supplier:supplier_b' };
        return { tags: '' }; // Nessun tag
    }
};

// === TEST RUNNER ===========================================================

async function runTests() {
    let passed = 0;
    let failed = 0;

    async function test(name, fn) {
        try {
            await fn();
            console.log(`  ✅ ${name}`);
            passed++;
        } catch (e) {
            console.log(`  ❌ ${name}: ${e.message}`);
            console.error(e);
            failed++;
        }
    }

    console.log('\n🔄 TEST ORDER ROUTER');
    console.log('─'.repeat(50));

    // Setup Mock Notifier
    const mockNotifier = {
        sendOrderAlert: async (report) => {
            console.log(`  🔔 Mock Notifier: Alert received for Order ${report.shopifyOrderId}`);
            mockNotifier.lastReport = report;
        },
        lastReport: null
    };

    // Setup Router con Mock
    const supplier_a = createMockSupplier('Supplier A', MOCK_SUPPLIER_A_PRODUCTS);
    const supplier_b = createMockSupplier('Supplier B', MOCK_SUPPLIER_B_PRODUCTS);
    const router = new OrderRouter({ supplier_a, supplier_b, shopify: MOCK_SHOPIFY, notifier: mockNotifier });

    const baseOrder = {
        id: 999,
        order_number: 1001,
        name: '#1001',
        shipping_address: {
            first_name: 'Mario', last_name: 'Rossi',
            address1: 'Via Roma 1', city: 'Milano', zip: '20100', country_code: 'IT'
        }
    };

    // 1. Test Tag Priority: JKN
    await test('Routing basato su Tag (Supplier A)', async () => {
        mockNotifier.lastReport = null;
        const order = {
            ...baseOrder,
            line_items: [
                { id: 1, product_id: 101, sku: 'NK-100', variant_title: '42', quantity: 1 }
            ]
        };

        const result = await router.routeOrder(order);

        if (!result.supplier_a) throw new Error('Doveva andare a Supplier A');
        if (result.supplier_b) throw new Error('Non doveva andare a Supplier B');
        if (result.errors.length > 0) throw new Error(`Errori: ${result.errors}`);

        if (!mockNotifier.lastReport) throw new Error('Notifier non chiamato');
        if (mockNotifier.lastReport.supplier_a.status !== 'SUCCESS') throw new Error('Report notifica errato');
    });

    // 2. Test Tag Priority: Turum
    await test('Routing basato su Tag (Turum)', async () => {
        mockNotifier.lastReport = null;
        const order = {
            ...baseOrder,
            line_items: [
                { id: 2, product_id: 102, sku: 'AD-200', variant_title: '43', quantity: 1 }
            ]
        };

        const result = await router.routeOrder(order);

        if (!result.supplier_b) throw new Error('Doveva andare a Turum');
        if (result.supplier_a) throw new Error('Non doveva andare a JKN');
        if (!mockNotifier.lastReport) throw new Error('Notifier non chiamato');
    });

    // 3. Test Fallback: No Tag -> Miglior Prezzo (Turum vince su NK-100)
    await test('Fallback su Miglior Prezzo (Turum vince: 75 vs 80)', async () => {
        const order = {
            ...baseOrder,
            line_items: [
                { id: 3, product_id: 999, sku: 'NK-100', variant_title: '42', quantity: 1 }
            ]
        };

        const result = await router.routeOrder(order);

        if (!result.supplier_b) throw new Error('Doveva andare a Turum per prezzo migliore');
        if (result.supplier_a) throw new Error('Non doveva andare a JKN');
    });

    // 4. Test OOS Handling (Nessuno ha stock)
    await test('Gestione OOS globale', async () => {
        mockNotifier.lastReport = null;
        const order = {
            ...baseOrder,
            line_items: [
                { id: 4, product_id: 999, sku: 'NON-EXISTENT', variant_title: '99', quantity: 1 }
            ]
        };

        const result = await router.routeOrder(order);

        if (result.supplier_a || result.supplier_b) throw new Error('Doveva fallire il routing');
        if (!mockNotifier.lastReport) throw new Error('Notifier non chiamato per OOS');
        if (mockNotifier.lastReport.unassigned.length === 0) throw new Error('Report OOS vuoto');
    });

    // 5. Test Split Order (2 Item -> 1 JKN, 1 Turum)
    await test('Split Order (1 JKN tag, 1 Turum tag)', async () => {
        const order = {
            ...baseOrder,
            line_items: [
                { id: 1, product_id: 101, sku: 'NK-100', variant_title: '42', quantity: 1 }, // JKN Tag
                { id: 2, product_id: 102, sku: 'AD-200', variant_title: '43', quantity: 1 }  // Turum Tag
            ]
        };

        const result = await router.routeOrder(order);

        if (!result.supplier_a) throw new Error('Manca parte JKN');
        if (!result.supplier_b) throw new Error('Manca parte Turum');
        if (result.supplier_a.items !== 1) throw new Error('JKN items count errato');
        if (result.supplier_b.items !== 1) throw new Error('Turum items count errato');
    });

    console.log(`\n${'='.repeat(50)}`);
    console.log(`✅ Passati: ${passed}  ❌ Falliti: ${failed}`);
    console.log(`${'='.repeat(50)}\n`);

    if (failed > 0) process.exit(1);
}

runTests().catch(console.error);
