/**
 * Test JSON Loader + Whitelist + Pricing Pipeline
 * 
 * Verifica il flusso completo:
 *   JSON files → JsonDataLoader → WhitelistFilter + PricingEngine → prodotti finali
 */

const JsonDataLoader = require('../src/pricing/json-loader');
const WhitelistFilter = require('../src/filtering/whitelist-filter');
const PricingEngine = require('../src/pricing/pricing-engine');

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

    // === JSON LOADER ===
    console.log('\n📂 JSON LOADER');
    console.log('─'.repeat(50));

    const loader = new JsonDataLoader();

    test('validate() conferma che i file sono validi', () => {
        const result = loader.validate();
        if (!result.valid) throw new Error(`Errori: ${result.errors.join(', ')}`);
        console.log(`      → Whitelist: ${result.whitelistCount} prodotti`);
        console.log(`      → Pricing: ${result.pricingCount} prodotti`);
    });

    test('loadWhitelist() carica prodotti', () => {
        const data = loader.loadWhitelist();
        if (!Array.isArray(data)) throw new Error('Non è un array');
        if (data.length === 0) throw new Error('Array vuoto');
        if (!data[0].sku) throw new Error('Manca campo sku');
        console.log(`      → ${data.length} prodotti, primo: ${data[0].sku}`);
    });

    test('loadPricing() carica prezzi', () => {
        const data = loader.loadPricing();
        if (!Array.isArray(data)) throw new Error('Non è un array');
        if (data.length === 0) throw new Error('Array vuoto');
        if (!data[0].prezzo_vendita) throw new Error('Manca campo prezzo_vendita');
        console.log(`      → ${data.length} prodotti, primo: ${data[0].sku} a €${data[0].prezzo_vendita}`);
    });

    test('loadAll() carica entrambi', () => {
        const { whitelist, pricing } = loader.loadAll();
        if (whitelist.length === 0) throw new Error('Whitelist vuota');
        if (pricing.length === 0) throw new Error('Pricing vuoto');
    });

    // === PIPELINE COMPLETA ===
    console.log('\n🔗 PIPELINE: JSON → Whitelist → Pricing');
    console.log('─'.repeat(50));

    // Simula prodotti da fornitori (usando SKU reali dal whitelist.json)
    const mockSupplierProducts = [
        { sku: 'HV0823-200', name: 'Jordan 4 Cozy Girl', price: 124, supplierName: 'supplier_b', totalStock: 20, variants: [] },
        { sku: 'AQ9129-101', name: 'Jordan 4 Vivid Sulfur', price: 105, supplierName: 'supplier_a', totalStock: 15, variants: [] },
        { sku: 'FZ4810-200', name: 'Jordan 4 A Ma Maniere', price: 165, supplierName: 'supplier_b', totalStock: 30, variants: [] },
        { sku: 'HV0823-100', name: 'Jordan 4 Forget Me Not', price: 125, supplierName: 'supplier_a', totalStock: 8, variants: [] },
        { sku: 'IB6716-100', name: 'Jordan 4 Denim Worn Blue', price: 127, supplierName: 'supplier_b', totalStock: 10, variants: [] },
        { sku: 'NOT-IN-LIST', name: 'Prodotto random', price: 50, supplierName: 'supplier_a', totalStock: 5, variants: [] },
    ];

    test('Pipeline completa: JSON → filter → price → output', () => {
        const { whitelist: wData, pricing: pData } = loader.loadAll();

        // Step 1: Carica whitelist
        const whitelist = new WhitelistFilter();
        whitelist.loadFromArray(wData);

        // Step 2: Carica pricing
        const pricing = new PricingEngine({ defaultMarkup: 1.5, defaultMinMargin: 15 });
        pricing.loadFromArray(pData);

        // Step 3: Filtra
        const filtered = whitelist.apply(mockSupplierProducts);

        // Step 4: Prezza
        const priced = pricing.applyPricingBatch(filtered);

        // Verifica
        const wSummary = whitelist.summary();
        const pSummary = pricing.summary(priced);

        console.log(`      → Whitelist: ${wSummary.active} attivi su ${wSummary.total}`);
        console.log(`      → Input: ${mockSupplierProducts.length} → Filtrati: ${filtered.length} → Prezzati: ${priced.length}`);
        console.log(`      → Prezzi da JSON: ${pSummary.fromCatalog}, da markup: ${pSummary.fromMarkup}`);

        // Mostra risultati
        console.log('\n   📋 PRODOTTI FINALI:');
        priced.forEach((p, i) => {
            const marginOk = pricing.hasMinimumMargin(p) ? '✓' : '✗';
            const supplier = whitelist.getPreferredSupplier(p.sku) || 'auto';
            console.log(`   ${i + 1}. ${p.name}`);
            console.log(`      SKU: ${p.sku} | €${p.costPrice} → €${p.retailPrice} | Margine: €${p.margin} (${p.marginPct}%) ${marginOk}`);
            console.log(`      Fonte prezzo: ${p.pricingSource} | Fornitore pref: ${supplier}`);
            console.log('');
        });

        if (filtered.length !== 5) throw new Error(`Attesi 5 filtrati (5 attivi dalla whitelist), ottenuti ${filtered.length}`);
        if (priced.length !== 5) throw new Error(`Attesi 5 prezzati, ottenuti ${priced.length}`);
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
