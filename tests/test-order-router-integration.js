/**
 * TEST INTEGRATION: Order Router con Payload Realistico Shopify
 * 
 * Verifica che il parsing dell'ordine (indirizzi, line items, proprietà)
 * funzioni correttamente con la struttura annidata reale di Shopify.
 */

const OrderRouter = require('../src/orders/order-router');

// Payload estratto da documentazione Shopify (o ordine reale anonimizzato)
const REAL_SHOPIFY_ORDER = {
    "id": 450789469,
    "admin_graphql_api_id": "gid://shopify/Order/450789469",
    "app_id": 580111,
    "browser_ip": "192.168.1.1",
    "buyer_accepts_marketing": false,
    "cancel_reason": null,
    "cancelled_at": null,
    "cart_token": "68778783ad298f1c80c3bafcddeea02f",
    "checkout_id": 901414060,
    "checkout_token": "bd5a8aa1ecd019dd3520ff791ee3a24c",
    "client_details": {
        "accept_language": "en-US,en;q=0.9",
        "browser_height": 1320,
        "browser_ip": "216.191.105.146",
        "browser_width": 1280,
        "session_hash": null,
        "user_agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_13_1) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/62.0.3202.94 Safari/537.36"
    },
    "closed_at": null,
    "confirmed": true,
    "contact_email": "bob.norman@hostmail.com",
    "created_at": "2008-01-10T11:00:00-05:00",
    "currency": "USD",
    "current_subtotal_price": "199.00",
    "current_subtotal_price_set": {
        "shop_money": {
            "amount": "199.00",
            "currency_code": "USD"
        },
        "presentment_money": {
            "amount": "199.00",
            "currency_code": "USD"
        }
    },
    "email": "bob.norman@hostmail.com",
    "financial_status": "authorized",
    "name": "#1001",
    "note": null,
    "number": 1,
    "order_number": 1001,
    "order_status_url": "https://jsmith.myshopify.com/548380009/orders/b1946ac924b2d244de7d56308d1390c2/authenticate?key=46ef0471",
    "phone": "+15555555555",
    "shipping_address": {
        "first_name": "Bob",
        "address1": "123 Maple St",
        "phone": "555-555-5555",
        "city": "Louisville",
        "zip": "40202",
        "province": "Kentucky",
        "country": "United States",
        "last_name": "Norman",
        "address2": null,
        "company": null,
        "latitude": 45.41634,
        "longitude": -75.6868,
        "name": "Bob Norman",
        "country_code": "US",
        "province_code": "KY"
    },
    "line_items": [
        {
            "id": 466157049,
            "admin_graphql_api_id": "gid://shopify/LineItem/466157049",
            "fulfillable_quantity": 1,
            "fulfillment_service": "manual",
            "fulfillment_status": null,
            "gift_card": false,
            "grams": 200,
            "name": "IPod Nano - 8GB",
            "price": "199.00",
            "price_set": {
                "shop_money": {
                    "amount": "199.00",
                    "currency_code": "USD"
                },
                "presentment_money": {
                    "amount": "199.00",
                    "currency_code": "USD"
                }
            },
            "product_exists": true,
            "product_id": 632910392,
            "properties": [],
            "quantity": 1,
            "requires_shipping": true,
            "sku": "IPOD2008GREEN",
            "taxable": true,
            "title": "IPod Nano - 8GB",
            "total_discount": "0.00",
            "total_discount_set": {
                "shop_money": {
                    "amount": "0.00",
                    "currency_code": "USD"
                },
                "presentment_money": {
                    "amount": "0.00",
                    "currency_code": "USD"
                }
            },
            "variant_id": 39072856,
            "variant_inventory_management": "shopify",
            "variant_title": "green",
            "vendor": null,
            "tax_lines": [],
            "duties": [],
            "discount_allocations": []
        }
    ]
};

// === MOCKS ===

const mockSupplierA = {
    name: 'Supplier A',
    fetchProducts: async () => [
        { sku: 'IPOD2008GREEN', price: 150.00, variants: [{ sizeEU: 'green', quantity: 10, supplierVariantId: 'SUPPLIER_A-IPOD' }] }
    ],
    createOrder: async () => ({ id: 'SUPPLIER_A-REAL-1', status: 'SUCCESS' })
};

const mockSupplierB = {
    name: 'Supplier B',
    fetchProducts: async () => [], // Empty
    createOrder: async () => ({})
};

const mockShopify = {
    getProduct: async (_id) => ({ tags: 'supplier:supplier_a' })
};


async function runIntegrationTest() {
    console.log('🔄 INTEGRATION TEST: Real Payload Parsing');

    const router = new OrderRouter({ supplier_a: mockSupplierA, supplier_b: mockSupplierB, shopify: mockShopify });

    try {
        const result = await router.routeOrder(REAL_SHOPIFY_ORDER);

        console.log('Result:', JSON.stringify(result, null, 2));

        if (result.supplier_a?.status === 'SUCCESS' && result.supplier_a.items === 1) {
            console.log('✅ Payload reale parsato correttamente e inviato a Supplier A');
        } else {
            console.error('❌ Fallito parsing payload reale');
            process.exit(1);
        }

    } catch (e) {
        console.error('❌ Crash su payload:', e);
        process.exit(1);
    }
}

runIntegrationTest();
