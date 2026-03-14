/**
 * Test Story 1.2 — JKN Supplier (Inventario)
 * 
 * Verifica:
 * 1. SupplierA si istanzia correttamente
 * 2. testConnection() funziona
 * 3. fetchProducts() con paginazione limitata
 * 4. normalizeProduct() produce il formato standard
 * 5. Mostra 5 prodotti normalizzati
 */

const { config } = require('../src/config');
const SupplierA = require('../src/suppliers/supplier-a');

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

    const jkn = new SupplierA(config.suppliers.supplier_a);

    // === ISTANZA ===
    console.log('\n🏗️  ISTANZA TESTS');

    test('SupplierA è istanziato correttamente', () => {
        if (jkn.name !== 'supplier_a') throw new Error(`Nome: ${jkn.name}`);
        if (!jkn.config.apiKey) throw new Error('apiKey mancante');
        if (!jkn.client) throw new Error('Axios client mancante');
    });

    test('supportsOrders è true', () => {
        if (jkn.supportsOrders !== true) throw new Error(`supportsOrders: ${jkn.supportsOrders}`);
    });

    // === CONNESSIONE ===
    console.log('\n🌐 CONNESSIONE');

    await testAsync('testConnection() ritorna connected: true', async () => {
        const result = await jkn.testConnection();
        if (!result.connected) throw new Error(`connected: false, error: ${result.error}`);
        console.log(`      → debug: ${result.info.isDebug}, rate_limit: ${result.info.rateLimit}`);
    });

    // === FETCH PRODOTTI ===
    console.log('\n📦 FETCH PRODOTTI (1 pagina, 10 prodotti)');

    let products = [];

    await testAsync('fetchProducts() ritorna array non vuoto', async () => {
        products = await jkn.fetchProducts({ maxPages: 1, pageSize: 10 });
        if (!Array.isArray(products)) throw new Error('Non è un array');
        if (products.length === 0) throw new Error('Array vuoto');
        console.log(`      → ${products.length} prodotti recuperati`);
    });

    // === NORMALIZZAZIONE ===
    console.log('\n🔄 NORMALIZZAZIONE');

    test('Ogni prodotto ha supplierName = "jkn"', () => {
        for (const p of products) {
            if (p.supplierName !== 'supplier_a') throw new Error(`supplierName: ${p.supplierName}`);
        }
    });

    test('Ogni prodotto ha campi obbligatori', () => {
        const required = ['supplierProductId', 'sku', 'name', 'brand', 'price', 'totalStock', 'variants'];
        for (const p of products) {
            for (const field of required) {
                if (p[field] === undefined) throw new Error(`Campo mancante: ${field} in ${p.sku}`);
            }
        }
    });

    test('Varianti hanno formato corretto', () => {
        const withVariants = products.filter(p => p.variants.length > 0);
        if (withVariants.length === 0) throw new Error('Nessun prodotto con varianti');
        for (const p of withVariants) {
            for (const v of p.variants) {
                if (!v.supplierVariantId) throw new Error(`Variante senza ID in ${p.sku}`);
                if (v.quantity === undefined) throw new Error(`Variante senza quantity in ${p.sku}`);
            }
        }
    });

    test('Prezzo è un numero valido', () => {
        for (const p of products) {
            if (typeof p.price !== 'number' || isNaN(p.price)) {
                throw new Error(`Prezzo invalido: ${p.price} in ${p.sku}`);
            }
        }
    });

    test('Currency è EUR', () => {
        for (const p of products) {
            if (p.currency !== 'EUR') throw new Error(`Currency: ${p.currency} in ${p.sku}`);
        }
    });

    // === DISPLAY 5 PRODOTTI ===
    console.log('\n📋 PRIMI 5 PRODOTTI NORMALIZZATI');
    console.log('─'.repeat(70));

    products.slice(0, 5).forEach((p, i) => {
        const sizeSummary = p.variants.length > 0
            ? p.variants.map(v => `${v.sizeEU}(${v.quantity})`).join(', ')
            : 'nessuna';
        console.log(`${i + 1}. ${p.brand} — ${p.name}`);
        console.log(`   SKU: ${p.sku} | Prezzo: €${p.price.toFixed(2)} | Stock: ${p.totalStock}`);
        console.log(`   Genere: ${p.gender} | Categoria: ${p.category}`);
        console.log(`   Taglie: ${sizeSummary}`);
        console.log(`   ID fornitore: ${p.supplierProductId}`);
        if (p.imageUrl) console.log(`   Immagine: ${p.imageUrl.substring(0, 60)}...`);
        console.log('');
    });

    // === RISULTATI ===
    console.log(`${'='.repeat(40)}`);
    console.log(`✅ Passati: ${passed}  ❌ Falliti: ${failed}`);
    console.log(`${'='.repeat(40)}\n`);

    if (failed > 0) process.exit(1);
}

runTests().catch(e => {
    console.error('Test crash:', e.message);
    process.exit(1);
});
