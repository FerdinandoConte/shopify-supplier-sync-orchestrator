/**
 * Test Story 2.2 — Whitelist + Pricing
 * 
 * Parte A: WhitelistFilter (con dati mock)
 *   1. loadFromArray() carica correttamente
 *   2. isAllowed() identifica SKU attivi
 *   3. apply() filtra prodotti
 *   4. getPreferredSupplier() ritorna fornitore
 *   5. summary() genera report
 * 
 * Parte B: PricingEngine (con dati mock)
 *   6. loadFromArray() carica prezzi
 *   7. applyPricing() with catalog price
 *   8. applyPricing() con markup di default
 *   9. hasMinimumMargin() verifica margine
 *   10. summary() report pricing
 * 
 * Parte C: Pipeline completa (mock whitelist + pricing → prodotti filtrati e prezzati)
 */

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

    // === DATI MOCK ===
    const mockWhitelist = [
        { sku: 'FZ5808-015', nome: 'Nike Air Max 1', attivo: 'SI', fornitore_preferito: 'supplier_a', note: 'Bestseller' },
        { sku: 'HQ3072-400', nome: 'Nike Zoom Field Jaxx', attivo: 'SI', fornitore_preferito: 'supplier_b', note: '' },
        { sku: 'CD0609-034', nome: 'Nike Air Max Plus GS', attivo: 'NO', fornitore_preferito: '', note: 'Sospeso' },
        { sku: '553558-092', nome: 'Jordan 1 Low', attivo: 'SI', fornitore_preferito: '', note: '' },
    ];

    const mockPricing = [
        { sku: 'FZ5808-015', prezzo_vendita: '140', margine_minimo: '20' },
        { sku: 'HQ3072-400', prezzo_vendita: '180', margine_minimo: '25' },
        { sku: '553558-092', prezzo_vendita: '120', margine_minimo: '15' },
    ];

    const mockProducts = [
        { sku: 'FZ5808-015', name: 'Nike Air Max 1', price: 82, supplierName: 'supplier_a', totalStock: 20, variants: [] },
        { sku: 'HQ3072-400', name: 'Nike Zoom Field Jaxx', price: 95, supplierName: 'supplier_b', totalStock: 15, variants: [] },
        { sku: 'CD0609-034', name: 'Nike Air Max Plus GS', price: 66, supplierName: 'supplier_b', totalStock: 10, variants: [] },
        { sku: '553558-092', name: 'Jordan 1 Low', price: 65, supplierName: 'supplier_a', totalStock: 8, variants: [] },
        { sku: 'UNKNOWN-001', name: 'Prodotto non in whitelist', price: 50, supplierName: 'supplier_a', totalStock: 5, variants: [] },
    ];

    // ==========================================
    // PARTE A: WhitelistFilter
    // ==========================================
    console.log('\n📋 PARTE A: WhitelistFilter');
    console.log('─'.repeat(50));

    const whitelist = new WhitelistFilter();

    test('loadFromArray() carica 4 SKU', () => {
        const count = whitelist.loadFromArray(mockWhitelist);
        if (count !== 4) throw new Error(`Attesi 4, caricati ${count}`);
    });

    test('isAllowed("FZ5808-015") → true (attivo)', () => {
        if (!whitelist.isAllowed('FZ5808-015')) throw new Error('Dovrebbe essere consentito');
    });

    test('isAllowed("CD0609-034") → false (non attivo)', () => {
        if (whitelist.isAllowed('CD0609-034')) throw new Error('Non dovrebbe essere consentito');
    });

    test('isAllowed("UNKNOWN-001") → false (non in whitelist)', () => {
        if (whitelist.isAllowed('UNKNOWN-001')) throw new Error('Non dovrebbe essere consentito');
    });

    test('apply() filtra da 5 a 3 prodotti', () => {
        const filtered = whitelist.apply(mockProducts);
        if (filtered.length !== 3) throw new Error(`Attesi 3, ottenuti ${filtered.length}`);
        const skus = filtered.map(p => p.sku);
        if (skus.includes('CD0609-034')) throw new Error('CD0609-034 non dovrebbe passare (non attivo)');
        if (skus.includes('UNKNOWN-001')) throw new Error('UNKNOWN-001 non dovrebbe passare');
    });

    test('getPreferredSupplier("HQ3072-400") → "turum"', () => {
        const sup = whitelist.getPreferredSupplier('HQ3072-400');
        if (sup !== 'supplier_b') throw new Error(`Atteso turum, ottenuto ${sup}`);
    });

    test('summary() genera report corretto', () => {
        const report = whitelist.summary();
        if (report.total !== 4) throw new Error(`Total: ${report.total}`);
        if (report.active !== 3) throw new Error(`Active: ${report.active}`);
        if (report.inactive !== 1) throw new Error(`Inactive: ${report.inactive}`);
        console.log(`      → ${report.active} attivi, ${report.inactive} inattivi`);
        console.log(`      → Per fornitore: ${JSON.stringify(report.bySupplier)}`);
    });

    // ==========================================
    // PARTE B: PricingEngine
    // ==========================================
    console.log('\n💰 PARTE B: PricingEngine');
    console.log('─'.repeat(50));

    const pricing = new PricingEngine({ defaultMarkup: 1.5, defaultMinMargin: 15 });

    test('loadFromArray() carica 3 prezzi', () => {
        const count = pricing.loadFromArray(mockPricing);
        if (count !== 3) throw new Error(`Attesi 3, caricati ${count}`);
    });

    test('applyPricing() with catalog price', () => {
        const priced = pricing.applyPricing(mockProducts[0]); // FZ5808-015, costo 82, vendita 140
        if (priced.retailPrice !== 140) throw new Error(`Prezzo: ${priced.retailPrice}`);
        if (priced.priceSource !== 'catalog') throw new Error(`Source: ${priced.priceSource}`);
        if (priced.margin !== 58) throw new Error(`Margine: ${priced.margin}`);
        console.log(`      → €${priced.costPrice} → €${priced.retailPrice} (margine: €${priced.margin}, ${priced.marginPct}%)`);
    });

    test('applyPricing() with default markup for SKUs not in catalog', () => {
        const priced = pricing.applyPricing(mockProducts[4]); // UNKNOWN-001, cost 50, not in catalog
        if (priced.priceSource !== 'markup') throw new Error(`Source: ${priced.priceSource}`);
        if (priced.retailPrice !== 75) throw new Error(`Prezzo atteso 75 (50*1.5), ottenuto ${priced.retailPrice}`);
        console.log(`      → €${priced.costPrice} → €${priced.retailPrice} (markup default 1.5x)`);
    });

    test('hasMinimumMargin() verifica margine', () => {
        const highMargin = pricing.applyPricing(mockProducts[0]); // margine 58€
        const lowMarginProduct = { sku: 'FZ5808-015', price: 135, supplierName: 'test' };
        const lowMargin = pricing.applyPricing(lowMarginProduct); // margine 5€ (140-135)
        if (!pricing.hasMinimumMargin(highMargin)) throw new Error('Margine alto dovrebbe passare');
        if (pricing.hasMinimumMargin(lowMargin)) throw new Error('Margine basso non dovrebbe passare');
        console.log(`      → €${highMargin.margin} ≥ min €20 ✓ | €${lowMargin.margin} < min €20 ✗`);
    });

    test('summary() report pricing', () => {
        const pricedProducts = pricing.applyPricingBatch(mockProducts);
        const report = pricing.summary(pricedProducts);
        if (report.fromCatalog !== 3) throw new Error(`fromCatalog: ${report.fromCatalog}`);
        if (report.fromMarkup !== 2) throw new Error(`fromMarkup: ${report.fromMarkup}`);
        console.log(`      → Catalog: ${report.fromCatalog}, Markup: ${report.fromMarkup}, Avg margin: €${report.avgMargin}`);
    });

    // ==========================================
    // PARTE C: Pipeline completa
    // ==========================================
    console.log('\n🔗 PARTE C: Pipeline (Whitelist → Pricing)');
    console.log('─'.repeat(50));

    test('Pipeline: whitelist → pricing → prodotti finali', () => {
        // Step 1: Filtra con whitelist
        const whitelisted = whitelist.apply(mockProducts);

        // Step 2: Applica pricing
        const priced = pricing.applyPricingBatch(whitelisted);

        // Step 3: Verifica margini
        const withGoodMargin = priced.filter(p => pricing.hasMinimumMargin(p));

        console.log(`      → Input: ${mockProducts.length} prodotti`);
        console.log(`      → Dopo whitelist: ${whitelisted.length}`);
        console.log(`      → Dopo pricing: ${priced.length}`);
        console.log(`      → Con margine sufficiente: ${withGoodMargin.length}`);

        // Mostra risultati
        console.log('\n   📋 PRODOTTI FINALI:');
        priced.forEach((p, i) => {
            const marginOk = pricing.hasMinimumMargin(p) ? '✓' : '✗';
            const supplier = whitelist.getPreferredSupplier(p.sku) || '-';
            console.log(`   ${i + 1}. ${p.name}`);
            console.log(`      SKU: ${p.sku} | Costo: €${p.costPrice} → Vendita: €${p.retailPrice} | Margine: €${p.margin} (${p.marginPct}%) ${marginOk}`);
            console.log(`      Source: ${p.priceSource} | Fornitore pref: ${supplier}`);
            console.log('');
        });

        if (priced.length !== 3) throw new Error(`Attesi 3, ottenuti ${priced.length}`);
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
