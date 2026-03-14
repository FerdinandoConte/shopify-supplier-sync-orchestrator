/**
 * Test Story 4.4 — Order Tracker
 * 
 * Verifica:
 * 1. Recupero ordini aperti da Shopify (Mock).
 * 2. Estrazione ID fornitore dai note_attributes.
 * 3. Polling status fornitore (JKN Shipped vs Turum Pending).
 * 4. Creazione Fulfillment su Shopify solo se spedito.
 * 5. Gestione errori e ordini misti.
 */

const OrderTracker = require('../src/orders/order-tracker');

// === MOCKS ===

const mockShopify = {
    getOpenOrders: async () => [
        {
            id: 101, order_number: 1001,
            note_attributes: [{ name: 'supplier_order_id_jkn', value: 'JKN-123' }],
            fulfillment_status: null
        },
        {
            id: 102, order_number: 1002,
            note_attributes: [{ name: 'supplier_order_id_turum', value: 'RES-456' }],
            fulfillment_status: null
        },
        {
            id: 103, order_number: 1003,
            note_attributes: [],
            fulfillment_status: null
        }
    ],
    createFulfillment: async (payload) => {
        console.log(`[MockShopify] Fulfillment created for #${payload.order_id} (Tracking: ${payload.tracking_number})`);
        return { status: 'success' };
    },
    updateOrder: async (id, data) => {
        console.log(`[MockShopify] Order #${id} updated: ${JSON.stringify(data)}`);
    }
};

const mockJkn = {
    name: 'Supplier A',
    getOrderStatus: async (id) => {
        if (id === 'JKN-123') return { status: 'shipped', tracking_url: 'GLS-TRACK-001' };
        return { status: 'processing' };
    }
};

const mockTurum = {
    name: 'Supplier B',
    getOrderStatus: async (_id) => {
        return { status: 'PENDING_MANUAL' }; // Sempre manuale per ora
    }
};

// === TEST RUNNER ===

async function runTests() {
    console.log('\n🔄 TEST ORDER TRACKER');
    console.log('─'.repeat(50));

    const tracker = new OrderTracker({
        jkn: mockJkn,
        turum: mockTurum,
        shopify: mockShopify
    });

    try {
        const stats = await tracker.syncOrderStatuses();

        console.log('\n📊 Stats:', stats);

        // Verifiche
        if (stats.checked !== 3) throw new Error(`Checked ${stats.checked}, expected 3`);

        // Fulfilled: Solo JKN-123 è shipped
        // Turum è pending manual. Order 103 no supplier info.
        // Expect fulfilled = 1

        // Fix: OrderTracker logs "Sync complete. Fulfilled: X/Y". 
        // Tracker logic: loops openOrders. 
        // Order 101 (JKN) -> Shipped -> fulfilled++
        // Order 102 (Turum) -> Pending -> false
        // Order 103 (Null) -> false

        // Wait, OrderTracker `syncOrderStatuses` returns `{ checked, fulfilled }`.

        if (stats.fulfilled !== 1) throw new Error(`Fulfilled ${stats.fulfilled}, expected 1`);

        console.log('✅ Test Tracking Logica Passato');

    } catch (e) {
        console.error('❌ Test Fallito:', e);
        process.exit(1);
    }
}

runTests();
