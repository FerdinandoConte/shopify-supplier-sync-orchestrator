/**
 * Test Story 1.4 — Size Converter + Stock Depth Filter
 * 
 * Parte A: SizeConverter
 *   1. Conversione US Men → EU
 *   2. Conversione US Women → EU
 *   3. Normalizzazione frazioni Adidas (42 1/3 → 42.5)
 *   4. normalizeProductSizes() su prodotto con frazioni
 *   5. Tabella editabile (updateEntry)
 * 
 * Parte B: StockDepthFilter
 *   6. Prodotto con stock sufficiente → passa
 *   7. Prodotto con poche taglie → non passa
 *   8. Prodotto con poco stock per taglia → non passa
 *   9. apply() filtra lista mista
 *   10. summary() report corretto
 * 
 * Parte C: Integrazione reale (JKN o Turum)
 *   11. Fetch prodotti reali → normalize sizes → filter → mostra risultati
 */

const { config } = require('../src/config');
const SizeConverter = require('../src/sizing/size-converter');
const StockDepthFilter = require('../src/filtering/stock-depth-filter');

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

    // ==========================================
    // PARTE A: SizeConverter
    // ==========================================
    console.log('\n👟 PARTE A: SizeConverter');
    console.log('─'.repeat(50));

    const converter = new SizeConverter();

    test('US Men 9 → EU 42.5', () => {
        const result = converter.toEU('9', 'MEN', 'US');
        if (result !== '42.5') throw new Error(`Atteso 42.5, ottenuto ${result}`);
    });

    test('US Men 10 → EU 44', () => {
        const result = converter.toEU('10', 'MEN', 'US');
        if (result !== '44') throw new Error(`Atteso 44, ottenuto ${result}`);
    });

    test('US Women 8 → EU 38.5', () => {
        const result = converter.toEU('8', 'WOMEN', 'US');
        if (result !== '38.5') throw new Error(`Atteso 38.5, ottenuto ${result}`);
    });

    test('Normalizza Adidas "42 1/3" → "42.5"', () => {
        const result = converter.normalize('42 1/3');
        if (result !== '42.5') throw new Error(`Atteso 42.5, ottenuto ${result}`);
    });

    test('Normalizza Adidas "36 2/3" → "36.5"', () => {
        const result = converter.normalize('36 2/3');
        if (result !== '36.5') throw new Error(`Atteso 36.5, ottenuto ${result}`);
    });

    test('normalizeProductSizes() converte frazioni nelle varianti', () => {
        const product = {
            sku: 'TEST-001',
            variants: [
                { sizeEU: '42 1/3', quantity: 5 },
                { sizeEU: '43 1/3', quantity: 3 },
                { sizeEU: '44', quantity: 2 },
            ],
        };
        converter.normalizeProductSizes(product);
        if (product.variants[0].sizeEU !== '42.5') throw new Error(`Atteso 42.5, ottenuto ${product.variants[0].sizeEU}`);
        if (product.variants[1].sizeEU !== '43.5') throw new Error(`Atteso 43.5, ottenuto ${product.variants[1].sizeEU}`);
        if (product.variants[2].sizeEU !== '44') throw new Error(`Atteso 44, ottenuto ${product.variants[2].sizeEU}`);
    });

    test('updateEntry() modifica tabella', () => {
        converter.updateEntry('MEN_US', '9', '43'); // Override custom
        const result = converter.toEU('9', 'MEN', 'US');
        if (result !== '43') throw new Error(`Atteso 43, ottenuto ${result}`);
        // Ripristina
        converter.updateEntry('MEN_US', '9', '42.5');
    });

    // ==========================================
    // PARTE B: StockDepthFilter
    // ==========================================
    console.log('\n📦 PARTE B: StockDepthFilter');
    console.log('─'.repeat(50));

    const filter = new StockDepthFilter(config.rules);

    // Prodotto che PASSA: 5 taglie con 5+ paia ciascuna
    const goodProduct = {
        sku: 'GOOD-001',
        name: 'Nike Air Max 90 Deep Stock',
        totalStock: 30,
        variants: [
            { sizeEU: '40', sizeUS: '7', supplierVariantId: 'v1', quantity: 6 },
            { sizeEU: '41', sizeUS: '8', supplierVariantId: 'v2', quantity: 5 },
            { sizeEU: '42', sizeUS: '8.5', supplierVariantId: 'v3', quantity: 7 },
            { sizeEU: '43', sizeUS: '9.5', supplierVariantId: 'v4', quantity: 4 },
            { sizeEU: '44', sizeUS: '10', supplierVariantId: 'v5', quantity: 8 },
        ],
    };

    // Prodotto che NON PASSA: solo 2 taglie
    const fewSizesProduct = {
        sku: 'FEW-001',
        name: 'Jordan 1 Low Limited Sizes',
        totalStock: 10,
        variants: [
            { sizeEU: '42', sizeUS: '8.5', supplierVariantId: 'v1', quantity: 5 },
            { sizeEU: '43', sizeUS: '9.5', supplierVariantId: 'v2', quantity: 5 },
        ],
    };

    // Prodotto che NON PASSA: tante taglie ma poca profondità
    const shallowProduct = {
        sku: 'SHALLOW-001',
        name: 'Adidas Samba Shallow Stock',
        totalStock: 8,
        variants: [
            { sizeEU: '40', sizeUS: '7', supplierVariantId: 'v1', quantity: 1 },
            { sizeEU: '41', sizeUS: '8', supplierVariantId: 'v2', quantity: 2 },
            { sizeEU: '42', sizeUS: '8.5', supplierVariantId: 'v3', quantity: 1 },
            { sizeEU: '43', sizeUS: '9.5', supplierVariantId: 'v4', quantity: 3 },
            { sizeEU: '44', sizeUS: '10', supplierVariantId: 'v5', quantity: 1 },
        ],
    };

    test('Prodotto con stock sufficiente → passa', () => {
        const result = filter.analyze(goodProduct);
        if (!result.passes) throw new Error(`Non passa! qualifyingSizes: ${result.qualifyingSizes}`);
        console.log(`      → ${result.qualifyingSizes} taglie qualificate su ${result.totalSizes}`);
    });

    test('Prodotto con poche taglie → NON passa', () => {
        const result = filter.analyze(fewSizesProduct);
        if (result.passes) throw new Error('Passa ma non dovrebbe! Solo 2 taglie');
        console.log(`      → ${result.qualifyingSizes} taglie (serve min ${result.minSizesRequired})`);
    });

    test('Prodotto con poco stock per taglia → NON passa', () => {
        const result = filter.analyze(shallowProduct);
        if (result.passes) throw new Error('Passa ma non dovrebbe! Stock <4 per taglia');
        console.log(`      → ${result.qualifyingSizes} taglie con ≥${result.minPairsRequired} paia`);
    });

    test('apply() filtra lista mista correttamente', () => {
        const allProducts = [goodProduct, fewSizesProduct, shallowProduct];
        const filtered = filter.apply(allProducts);
        if (filtered.length !== 1) throw new Error(`Atteso 1 prodotto, ottenuti ${filtered.length}`);
        if (filtered[0].sku !== 'GOOD-001') throw new Error(`SKU errato: ${filtered[0].sku}`);
    });

    test('summary() produce report corretto', () => {
        const allProducts = [goodProduct, fewSizesProduct, shallowProduct];
        const report = filter.summary(allProducts);
        if (report.total !== 3) throw new Error(`Total: ${report.total}`);
        if (report.passed !== 1) throw new Error(`Passed: ${report.passed}`);
        if (report.filtered !== 2) throw new Error(`Filtered: ${report.filtered}`);
        console.log(`      → ${report.passed}/${report.total} passati (${report.passRate})`);
    });

    // ==========================================
    // PARTE C: Integrazione con dati reali Turum
    // ==========================================
    console.log('\n🔗 PARTE C: Integrazione con dati reali');
    console.log('─'.repeat(50));

    const SupplierB = require('../src/suppliers/supplier-b');
    const turum = new SupplierB(config.suppliers.supplier_b);

    await testAsync('Fetch Turum → normalize sizes → filter → mostra risultati', async () => {
        // Fetch 50 prodotti per test
        const products = await turum.fetchProducts({ limit: 50 });
        console.log(`      → ${products.length} prodotti recuperati da Turum`);

        // Normalizza taglie
        for (const p of products) {
            converter.normalizeProductSizes(p);
        }

        // Applica filtro
        const filteredWithDetails = filter.applyWithDetails(products);
        const report = filter.summary(products);

        console.log(`      → Filtro: ${report.passed}/${report.total} passano (${report.passRate})`);
        console.log(`      → Regole: ≥${report.rules.minSizes} taglie, ≥${report.rules.minPairsPerSize} paia/taglia`);

        // Mostra i prodotti che passano (max 5)
        if (filteredWithDetails.length > 0) {
            console.log('\n   📋 PRODOTTI CHE PASSANO IL FILTRO:');
            console.log('   ' + '─'.repeat(60));
            filteredWithDetails.slice(0, 5).forEach(({ product: p, analysis: a }, i) => {
                const sizeSummary = p.variants
                    .filter(v => v.quantity >= filter.minPairsPerSize)
                    .map(v => `${v.sizeEU}(${v.quantity})`)
                    .join(', ');
                console.log(`   ${i + 1}. ${p.brand} — ${p.name}`);
                console.log(`      SKU: ${p.sku} | €${p.price.toFixed(2)} | Stock totale: ${p.totalStock}`);
                console.log(`      Taglie qualificate: ${a.qualifyingSizes}/${a.totalSizes} → ${sizeSummary}`);
                console.log('');
            });
        } else {
            console.log('      → Nessun prodotto passa con questi criteri (normale per subset piccolo)');
        }

        // Il test passa se il fetch+normalize+filter funziona senza errori
        if (!Array.isArray(filteredWithDetails)) throw new Error('Risultato non è un array');
    });

    // === RISULTATI ===
    console.log(`\n${'='.repeat(40)}`);
    console.log(`✅ Passati: ${passed}  ❌ Falliti: ${failed}`);
    console.log(`${'='.repeat(40)}\n`);

    if (failed > 0) process.exit(1);
}

runTests().catch(e => {
    console.error('Test crash:', e.message);
    process.exit(1);
});
