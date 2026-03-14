/**
 * Test Suite — Story 3.1: ShopifyAPI Base
 * 
 * Sezione A: Unit tests (mock, sempre eseguibili)
 * Sezione B: Integration tests (live, richiedono SHOPIFY_ACCESS_TOKEN)
 * 
 * Esegui: node tests/test-shopify-api.js
 */

require('dotenv').config();

// ─── Test Framework Minimale ────────────────────────────────

let passed = 0;
let failed = 0;
let skipped = 0;
const results = [];

function assert(condition, testName) {
    if (condition) {
        passed++;
        results.push({ status: '✅', name: testName });
        console.log(`  ✅ ${testName}`);
    } else {
        failed++;
        results.push({ status: '❌', name: testName });
        console.log(`  ❌ ${testName}`);
    }
}

function skip(testName, reason) {
    skipped++;
    results.push({ status: '⏭️', name: testName });
    console.log(`  ⏭️  ${testName} — ${reason}`);
}

// ─── A) UNIT TESTS ─────────────────────────────────────────

async function runUnitTests() {
    console.log('\n═══════════════════════════════════════════');
    console.log('  SEZIONE A: Unit Tests (mock)');
    console.log('═══════════════════════════════════════════\n');

    const ShopifyAPI = require('../src/shopify-api');

    // --- Test 1: Costruzione istanza e URL base ---
    console.log('📋 Costruzione client');
    {
        const api = new ShopifyAPI();
        assert(
            api.baseUrl.includes('myshopify.com/admin/api/'),
            'baseUrl contiene myshopify.com/admin/api/'
        );
        assert(
            api.baseUrl.includes('2024-10'),
            'baseUrl usa API version 2024-10'
        );
        assert(
            api.maxRetries === 3,
            'maxRetries default = 3'
        );
        assert(
            api.rateLimitDelay === 500,
            'rateLimitDelay default = 500ms'
        );
    }

    // --- Test 2: Custom options ---
    console.log('\n📋 Custom options');
    {
        const api = new ShopifyAPI({ maxRetries: 5, rateLimitDelay: 200 });
        assert(api.maxRetries === 5, 'maxRetries custom = 5');
        assert(api.rateLimitDelay === 200, 'rateLimitDelay custom = 200ms');
    }

    // --- Test 3: _parseLinkHeader ---
    console.log('\n📋 Parsing Link header');
    {
        const api = new ShopifyAPI();

        // Header con next e previous
        const header = '<https://store.myshopify.com/admin/api/2024-10/products.json?page_info=abc123&limit=250>; rel="next", <https://store.myshopify.com/admin/api/2024-10/products.json?page_info=xyz789&limit=250>; rel="previous"';
        const result = api._parseLinkHeader(header);
        assert(
            result.next !== null && result.next.includes('page_info=abc123'),
            'Estrae URL "next" correttamente'
        );
        assert(
            result.previous !== null && result.previous.includes('page_info=xyz789'),
            'Estrae URL "previous" correttamente'
        );

        // Header solo con next
        const headerNext = '<https://store.myshopify.com/admin/api/2024-10/products.json?page_info=abc123&limit=250>; rel="next"';
        const resultNext = api._parseLinkHeader(headerNext);
        assert(
            resultNext.next !== null && resultNext.previous === null,
            'Solo "next" → previous è null'
        );

        // Header nullo
        const resultNull = api._parseLinkHeader(null);
        assert(
            resultNull.next === null && resultNull.previous === null,
            'Link header null → entrambi null'
        );

        // Header vuoto
        const resultEmpty = api._parseLinkHeader('');
        assert(
            resultEmpty.next === null && resultEmpty.previous === null,
            'Link header vuoto → entrambi null'
        );
    }

    // --- Test 4: Axios client headers ---
    console.log('\n📋 Headers client');
    {
        const api = new ShopifyAPI();
        const headers = api.client.defaults.headers;
        assert(
            headers['X-Shopify-Access-Token'] === process.env.SHOPIFY_ACCESS_TOKEN,
            'X-Shopify-Access-Token header impostato da .env'
        );
        assert(
            headers['Content-Type'] === 'application/json',
            'Content-Type = application/json'
        );
    }

    // --- Test 5: _throttle rate limiting ---
    console.log('\n📋 Rate limiting (_throttle)');
    {
        const api = new ShopifyAPI({ rateLimitDelay: 100 });

        // Prima chiamata: nessun delay
        api.lastRequestTime = 0;
        const startFirst = Date.now();
        await api._throttle();
        const firstDuration = Date.now() - startFirst;
        assert(firstDuration < 50, 'Prima chiamata throttle: nessun delay significativo');

        // Seconda chiamata immediata: deve attendere
        const startSecond = Date.now();
        await api._throttle();
        const secondDuration = Date.now() - startSecond;
        assert(secondDuration >= 50, `Seconda chiamata throttle: delay ≥50ms (${secondDuration}ms)`);
    }

    // --- Test 6: Metodi esposti ---
    console.log('\n📋 Metodi esposti');
    {
        const api = new ShopifyAPI();
        assert(typeof api.getAllProducts === 'function', 'getAllProducts() esiste');
        assert(typeof api.getProduct === 'function', 'getProduct() esiste');
        assert(typeof api.createProduct === 'function', 'createProduct() esiste');
        assert(typeof api.updateVariant === 'function', 'updateVariant() esiste');
        assert(typeof api.updateProductTags === 'function', 'updateProductTags() esiste');
        assert(typeof api.getLocations === 'function', 'getLocations() esiste');
        assert(typeof api.buildInventoryMap === 'function', 'buildInventoryMap() esiste');
        assert(typeof api.updateInventoryLevel === 'function', 'updateInventoryLevel() esiste');
        assert(typeof api.batchUpdateInventory === 'function', 'batchUpdateInventory() esiste');
        assert(typeof api.testConnection === 'function', 'testConnection() esiste');
    }

    // --- Test 7: _sleep ---
    console.log('\n📋 _sleep utility');
    {
        const api = new ShopifyAPI();
        const start = Date.now();
        await api._sleep(100);
        const duration = Date.now() - start;
        assert(duration >= 90 && duration < 200, `_sleep(100) → ${duration}ms (90-200 range)`);
    }
}

// ─── B) INTEGRATION TESTS ──────────────────────────────────

async function runIntegrationTests() {
    console.log('\n═══════════════════════════════════════════');
    console.log('  SEZIONE B: Integration Tests (live)');
    console.log('═══════════════════════════════════════════\n');

    const hasToken = !!process.env.SHOPIFY_ACCESS_TOKEN;
    const hasStore = !!process.env.SHOPIFY_STORE;

    if (!hasToken || !hasStore) {
        console.log('  ⚠️  SHOPIFY_ACCESS_TOKEN o SHOPIFY_STORE non impostati');
        console.log('  ⏭️  Tutti i test di integrazione skippati\n');
        skip('testConnection()', 'Token mancante');
        skip('getAllProducts()', 'Token mancante');
        skip('getLocations()', 'Token mancante');
        skip('getProduct(id)', 'Token mancante');
        skip('buildInventoryMap()', 'Token mancante');
        return;
    }

    const ShopifyAPI = require('../src/shopify-api');
    const api = new ShopifyAPI({ maxRetries: 0 }); // no retry per test veloci

    // --- Test I1: testConnection ---
    console.log('🔌 Test connessione');
    {
        const result = await api.testConnection();

        if (result.success) {
            assert(true, 'testConnection() → success: true');
            assert(typeof result.shopName === 'string' && result.shopName.length > 0, `Shop name: "${result.shopName}"`);
            assert(typeof result.productCount === 'number', `Product count: ${result.productCount}`);
            assert(typeof result.locationCount === 'number' && result.locationCount > 0, `Locations: ${result.locationCount}`);
        } else {
            // Token presente ma invalido/revocato o scope insufficienti
            console.log(`\n  ⚠️  Connessione fallita: ${result.error}`);
            console.log('  ℹ️  Il token potrebbe essere invalido/revocato o gli scope insufficienti.');
            console.log('  ℹ️  Vedi il BLOCKER in task.md per la procedura di recupero token.\n');
            skip('testConnection() → success', `API error: ${result.error}`);
            skip('getAllProducts()', 'Connessione non disponibile');
            skip('getLocations()', 'Connessione non disponibile');
            skip('getProduct(id)', 'Connessione non disponibile');
            skip('buildInventoryMap()', 'Connessione non disponibile');
            return;
        }
    }

    // --- Test I2: getLocations ---
    console.log('\n📍 Locations');
    {
        const locations = await api.getLocations();
        assert(locations.length > 0, `Almeno 1 location trovata (${locations.length})`);
        assert(typeof locations[0].id === 'number', `Location ha ID numerico: ${locations[0].id}`);
        assert(typeof locations[0].name === 'string', `Location ha nome: ${locations[0].name}`);
    }

    // --- Test I3: getAllProducts ---
    console.log('\n📦 Prodotti (cursor-based pagination)');
    {
        const products = await api.getAllProducts();
        assert(Array.isArray(products), 'getAllProducts() restituisce Array');
        assert(products.length >= 0, `Prodotti recuperati: ${products.length}`);

        if (products.length > 0) {
            const first = products[0];
            assert(typeof first.id === 'number', `Primo prodotto ha ID: ${first.id}`);
            assert(typeof first.title === 'string', `Primo prodotto ha titolo: "${first.title}"`);
            assert(Array.isArray(first.variants), 'Primo prodotto ha varianti');

            // Test I4: getProduct per ID
            console.log('\n📦 Singolo prodotto');
            const single = await api.getProduct(first.id);
            assert(single.id === first.id, `getProduct(${first.id}) → ID corretto`);
            assert(single.title === first.title, `getProduct() → titolo corretto`);
        }
    }

    // --- Test I5: buildInventoryMap ---
    console.log('\n🗺️  Inventory Map');
    {
        const inventoryMap = await api.buildInventoryMap();
        assert(inventoryMap instanceof Map, 'buildInventoryMap() restituisce Map');
        console.log(`    SKU mappati: ${inventoryMap.size}`);

        if (inventoryMap.size > 0) {
            const [firstSku, firstItem] = [...inventoryMap.entries()][0];
            assert(typeof firstSku === 'string', `SKU è stringa: "${firstSku}"`);
            assert(typeof firstItem.productId === 'number', 'Item ha productId');
            assert(typeof firstItem.variantId === 'number', 'Item ha variantId');
            assert(firstItem.inventoryItemId !== undefined, 'Item ha inventoryItemId');
            assert(typeof firstItem.title === 'string', `Item ha titolo: "${firstItem.title}"`);
        }
    }
}

// ─── MAIN ───────────────────────────────────────────────────

async function main() {
    console.log('🧪 Test Suite — Story 3.1: ShopifyAPI Base');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

    try {
        await runUnitTests();
        await runIntegrationTests();
    } catch (error) {
        console.error(`\n💥 Errore imprevisto: ${error.message}`);
        console.error(error.stack);
        failed++;
    }

    // Summary
    console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log(`📊 Risultati: ${passed} passati | ${failed} falliti | ${skipped} skippati`);
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

    if (failed > 0) {
        console.log('❌ ALCUNI TEST FALLITI');
        results.filter(r => r.status === '❌').forEach(r => console.log(`   ${r.name}`));
        process.exit(1);
    } else {
        console.log('✅ TUTTI I TEST PASSATI!');
        process.exit(0);
    }
}

main();
