/**
 * Test Story 1.3 — Turum Supplier (Inventario)
 * 
 * Verifica:
 * 1. SupplierB si istanzia correttamente
 * 2. supportsOrders è false
 * 3. testConnection() → connected: true + info account
 * 4. fetchProducts() → array non vuoto
 * 5. Ogni prodotto ha supplierName = "supplier_b"
 * 6. Ogni prodotto ha campi obbligatori
 * 7. Varianti hanno formato corretto
 * 8. Prezzo è un numero valido
 * 9. Currency è EUR
 */

const { config } = require('../src/config');
const SupplierB = require('../src/suppliers/supplier-b');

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

    const supplierB = new SupplierB(config.suppliers.supplier_b);

    // === ISTANZA ===
    console.log('\n🏗️  ISTANZA TESTS');

    test('SupplierB è istanziato correttamente', () => {
        if (supplierB.name !== 'supplier_b') throw new Error(`Nome: ${supplierB.name}`);
        if (!supplierB.config.email) throw new Error('email mancante');
        if (!supplierB.config.password) throw new Error('password mancante');
        if (!supplierB.client) throw new Error('Axios client mancante');
    });

    test('supportsOrders è false', () => {
        if (supplierB.supportsOrders !== false) throw new Error(`supportsOrders: ${supplierB.supportsOrders}`);
    });

    // === CONNESSIONE ===
    console.log('\n🌐 CONNESSIONE');

    await testAsync('testConnection() ritorna connected: true', async () => {
        const result = await supplierB.testConnection();
        if (!result.connected) throw new Error(`connected: false, error: ${result.error}`);
        console.log(`      → username: ${result.info.username}, company: ${result.info.companyName}`);
        console.log(`      → sizing: ${result.info.preferredSizing}, min_qty: ${result.info.minQuantity}`);
    });

    // === FETCH PRODOTTI ===
    console.log('\n📦 FETCH PRODOTTI (limitato a 20 per test)');

    let products = [];

    await testAsync('fetchProducts() ritorna array non vuoto', async () => {
        products = await supplierB.fetchProducts({ limit: 20 });
        if (!Array.isArray(products)) throw new Error('Non è un array');
        if (products.length === 0) throw new Error('Array vuoto');
        console.log(`      → ${products.length} prodotti recuperati`);
    });

    // === NORMALIZZAZIONE ===
    console.log('\n🔄 NORMALIZZAZIONE');

    test('Ogni prodotto ha supplierName = "supplier_b"', () => {
        for (const p of products) {
            if (p.supplierName !== 'supplier_b') throw new Error(`supplierName: ${p.supplierName}`);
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
