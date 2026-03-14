/**
 * Test Suite — Phase 7 Audit: Edge Cases
 * 
 * Covers:
 *   A) Whitelist: case-insensitive SKU, regex-like chars, empty list, unloaded error
 *   B) StockDepth: exact boundary (4 sizes/4 pairs), 0 sizes, empty variants
 *   C) Pricing: cost=0, negative margin, .99 rounding
 *   D) Scoring: tied scores → deterministic winner
 * 
 * Esegui: node tests/test-audit-edge-cases.js
 */

// ─── Test Framework Minimale ────────────────────────────────

let passed = 0;
let failed = 0;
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

// ─── A) WHITELIST EDGE CASES ────────────────────────────────

function testWhitelistEdgeCases() {
    console.log('\n═══════════════════════════════════════════');
    console.log('  A) Whitelist Edge Cases');
    console.log('═══════════════════════════════════════════\n');

    const WhitelistFilter = require('../src/filtering/whitelist-filter');

    // A1: Case-insensitive SKU matching
    console.log('📋 A1: Case-insensitive SKU');
    {
        const wl = new WhitelistFilter();
        wl.loadFromArray([
            { sku: 'FZ5808-015', nome: 'Nike Air Max 1', attivo: 'SI', fornitore_preferito: 'supplier_a' }
        ]);

        assert(wl.isAllowed('FZ5808-015'), 'Uppercase SKU → allowed');
        assert(wl.isAllowed('fz5808-015'), 'Lowercase SKU → allowed');
        assert(wl.isAllowed('Fz5808-015'), 'Mixed case SKU → allowed');
        assert(!wl.isAllowed('FZ5808-016'), 'Different SKU → not allowed');
    }

    // A2: Regex-like characters in SKU
    console.log('\n📋 A2: Regex-like chars in SKU');
    {
        const wl = new WhitelistFilter();
        wl.loadFromArray([
            { sku: 'ABC(123)-456', attivo: 'SI' },
            { sku: 'DEF[789]+GHI', attivo: 'SI' },
            { sku: 'JKL.*MNO', attivo: 'SI' },
        ]);

        assert(wl.isAllowed('ABC(123)-456'), 'SKU with parentheses → allowed');
        assert(wl.isAllowed('DEF[789]+GHI'), 'SKU with brackets and plus → allowed');
        assert(wl.isAllowed('JKL.*MNO'), 'SKU with dot-star → allowed');
        assert(wl.whitelist.size === 3, 'All 3 regex-like SKUs loaded');
    }

    // A3: Empty whitelist
    console.log('\n📋 A3: Empty whitelist');
    {
        const wl = new WhitelistFilter();
        wl.loadFromArray([]);

        assert(wl.loaded, 'Empty array loads successfully');
        assert(wl.whitelist.size === 0, 'No SKUs in whitelist');

        const products = [
            { sku: 'FZ5808-015', title: 'Some Shoe' },
            { sku: 'HQ3072-400', title: 'Another Shoe' },
        ];
        const filtered = wl.apply(products);
        assert(filtered.length === 0, 'apply() returns empty array');
    }

    // A4: Unloaded whitelist → throws
    console.log('\n📋 A4: Unloaded whitelist → error');
    {
        const wl = new WhitelistFilter();
        let threw = false;
        try {
            wl.apply([{ sku: 'X' }]);
        } catch (_e) {
            threw = true;
        }
        assert(threw, 'apply() on unloaded whitelist throws Error');
    }

    // A5: SKU with only whitespace → skipped
    console.log('\n📋 A5: Whitespace-only SKU → skipped');
    {
        const wl = new WhitelistFilter();
        const count = wl.loadFromArray([
            { sku: '  ', attivo: 'SI' },
            { sku: '', attivo: 'SI' },
            { sku: 'VALID-001', attivo: 'SI' },
        ]);
        assert(count === 1, 'Only valid SKU loaded (whitespace/empty skipped)');
    }
}

// ─── B) STOCK DEPTH EDGE CASES ──────────────────────────────

function testStockDepthEdgeCases() {
    console.log('\n═══════════════════════════════════════════');
    console.log('  B) Stock Depth Edge Cases');
    console.log('═══════════════════════════════════════════\n');

    const StockDepthFilter = require('../src/filtering/stock-depth-filter');
    const filter = new StockDepthFilter({ minSizes: 4, minPairsPerSize: 4 });

    // B1: Exactly 4 sizes, exactly 4 pairs each → passes
    console.log('📋 B1: Exact boundary (4 sizes, 4 pairs each)');
    {
        const product = {
            sku: 'BOUNDARY-001',
            totalStock: 16,
            variants: [
                { sizeEU: '40', quantity: 4 },
                { sizeEU: '41', quantity: 4 },
                { sizeEU: '42', quantity: 4 },
                { sizeEU: '43', quantity: 4 },
            ],
        };
        const analysis = filter.analyze(product);
        assert(analysis.passes, 'Exactly 4 sizes × 4 pairs → passes');
        assert(analysis.qualifyingSizes === 4, '4 qualifying sizes');
        assert(analysis.totalQualifyingStock === 16, '16 total qualifying stock');
    }

    // B2: 3 sizes with high stock → fails (below size threshold)
    console.log('\n📋 B2: 3 sizes with 100 pairs each → fails');
    {
        const product = {
            sku: 'FEW-SIZES-001',
            totalStock: 300,
            variants: [
                { sizeEU: '40', quantity: 100 },
                { sizeEU: '41', quantity: 100 },
                { sizeEU: '42', quantity: 100 },
            ],
        };
        const analysis = filter.analyze(product);
        assert(!analysis.passes, '3 sizes → fails even with 100 pairs each');
        assert(analysis.qualifyingSizes === 3, 'Only 3 qualifying sizes');
    }

    // B3: 4 sizes but only 3 pairs each → fails
    console.log('\n📋 B3: 4 sizes × 3 pairs → fails');
    {
        const product = {
            sku: 'LOW-STOCK-001',
            totalStock: 12,
            variants: [
                { sizeEU: '40', quantity: 3 },
                { sizeEU: '41', quantity: 3 },
                { sizeEU: '42', quantity: 3 },
                { sizeEU: '43', quantity: 3 },
            ],
        };
        const analysis = filter.analyze(product);
        assert(!analysis.passes, '4 sizes × 3 pairs → fails (need ≥4 pairs)');
        assert(analysis.qualifyingSizes === 0, '0 qualifying sizes (all below 4 pairs)');
    }

    // B4: Empty variants array
    console.log('\n📋 B4: Empty variants array');
    {
        const product = { sku: 'EMPTY-001', totalStock: 0, variants: [] };
        const analysis = filter.analyze(product);
        assert(!analysis.passes, 'Empty variants → fails');
        assert(analysis.qualifyingSizes === 0, '0 qualifying sizes');
    }

    // B5: Product with no variants property
    console.log('\n📋 B5: Missing variants property');
    {
        const product = { sku: 'NO-VARIANTS-001', totalStock: 0 };
        const analysis = filter.analyze(product);
        assert(!analysis.passes, 'No variants prop → fails gracefully');
        assert(analysis.qualifyingSizes === 0, '0 qualifying sizes');
    }

    // B6: apply() filters correctly
    console.log('\n📋 B6: apply() filters list');
    {
        const products = [
            {
                sku: 'GOOD', totalStock: 20, variants: [
                    { sizeEU: '40', quantity: 5 },
                    { sizeEU: '41', quantity: 5 },
                    { sizeEU: '42', quantity: 5 },
                    { sizeEU: '43', quantity: 5 },
                ]
            },
            {
                sku: 'BAD', totalStock: 6, variants: [
                    { sizeEU: '40', quantity: 3 },
                    { sizeEU: '41', quantity: 3 },
                ]
            },
        ];
        const result = filter.apply(products);
        assert(result.length === 1, 'apply() returns only passing products');
        assert(result[0].sku === 'GOOD', 'Passing product is GOOD');
    }
}

// ─── C) PRICING EDGE CASES ──────────────────────────────────

function testPricingEdgeCases() {
    console.log('\n═══════════════════════════════════════════');
    console.log('  C) Pricing Edge Cases');
    console.log('═══════════════════════════════════════════\n');

    const PricingEngine = require('../src/pricing/pricing-engine');

    // C1: Cost price = 0 → markup gives 0 (not NaN)
    console.log('📋 C1: Cost price = 0');
    {
        const pricing = new PricingEngine({ defaultMarkup: 1.5 });
        pricing.loadFromArray([]); // No catalog pricing
        const product = { sku: 'FREE-001', price: 0 };
        const priced = pricing.applyPricing(product);

        assert(priced.retailPrice === 0, 'retailPrice = 0 (Math.ceil(0 * 1.5) = 0)');
        assert(!isNaN(priced.margin), 'margin is not NaN');
        assert(priced.margin === 0, 'margin = 0');
        assert(!isNaN(priced.marginPct), 'marginPct is not NaN');
        assert(priced.marginPct === 0, 'marginPct = 0 (protected from division by 0)');
    }

    // C2: Negative margin scenario
    console.log('\n📋 C2: Negative margin');
    {
        const pricing = new PricingEngine();
        pricing.loadFromArray([
            { sku: 'LOSS-001', prezzo_vendita: '50', margine_minimo: '10' }
        ]);
        const product = { sku: 'LOSS-001', price: 80 }; // cost > retail
        const priced = pricing.applyPricing(product);

        assert(priced.retailPrice === 50, 'retailPrice = 50 (from catalog)');
        assert(priced.margin === -30, 'margin = -30 (negative)');
        assert(priced.marginPct < 0, 'marginPct is negative');
        assert(!pricing.hasMinimumMargin(priced), 'hasMinimumMargin → false');
    }

    // C3: .99 rounding with markup
    console.log('\n📋 C3: Rounding with markup');
    {
        const pricing = new PricingEngine({ defaultMarkup: 1.5 });
        pricing.loadFromArray([]);
        const product = { sku: 'ROUND-001', price: 99.99 };
        const priced = pricing.applyPricing(product);

        // Math.ceil(99.99 * 1.5) = Math.ceil(149.985) = 150
        assert(priced.retailPrice === 150, 'Math.ceil rounds 149.985 → 150');
        assert(Number.isInteger(priced.retailPrice), 'retailPrice is integer (Math.ceil)');
    }

    // C4: Catalog pricing overrides markup
    console.log('\n📋 C4: Catalog price overrides markup');
    {
        const pricing = new PricingEngine({ defaultMarkup: 1.5 });
        pricing.loadFromArray([
            { sku: 'OVERRIDE-001', prezzo_vendita: '200' }
        ]);
        const product = { sku: 'OVERRIDE-001', price: 100 };
        const priced = pricing.applyPricing(product);

        assert(priced.retailPrice === 200, 'Catalog price 200 overrides markup (150)');
        assert(priced.priceSource === 'catalog', 'Source is catalog');
    }

    // C5: Batch pricing
    console.log('\n📋 C5: applyPricingBatch');
    {
        const pricing = new PricingEngine({ defaultMarkup: 2.0 });
        pricing.loadFromArray([]);
        const products = [
            { sku: 'A', price: 10 },
            { sku: 'B', price: 20 },
        ];
        const batch = pricing.applyPricingBatch(products);
        assert(batch.length === 2, 'Batch returns all products');
        assert(batch[0].retailPrice === 20, 'First product: 10 × 2.0 = 20');
        assert(batch[1].retailPrice === 40, 'Second product: 20 × 2.0 = 40');
    }
}

// ─── D) SCORING DETERMINISM ─────────────────────────────────

function testScoringDeterminism() {
    console.log('\n═══════════════════════════════════════════');
    console.log('  D) Scoring Determinism');
    console.log('═══════════════════════════════════════════\n');

    const DynamicSupplierScore = require('../src/strategy/dynamic-supplier-score');

    // D1: Identical offers → consistent winner
    console.log('📋 D1: Identical scores → deterministic');
    {
        const scorer = new DynamicSupplierScore({
            weights: { price: 0.5, stock: 0.3, preference: 0.2 }
        });

        const offers = [
            {
                supplierName: 'supplier_a',
                sku: 'TIE-001',
                price: 100,
                variants: [
                    { sizeEU: '40', quantity: 5 },
                    { sizeEU: '41', quantity: 5 },
                    { sizeEU: '42', quantity: 5 },
                    { sizeEU: '43', quantity: 5 },
                ],
            },
            {
                supplierName: 'supplier_b',
                sku: 'TIE-001',
                price: 100,
                variants: [
                    { sizeEU: '40', quantity: 5 },
                    { sizeEU: '41', quantity: 5 },
                    { sizeEU: '42', quantity: 5 },
                    { sizeEU: '43', quantity: 5 },
                ],
            },
        ];

        // Run 10 times — must always return same winner
        const winners = [];
        for (let i = 0; i < 10; i++) {
            const result = scorer.selectBest('TIE-001', offers);
            winners.push(result.winnerSupplier);
        }

        const allSame = winners.every(w => w === winners[0]);
        assert(allSame, `Tied scores → always ${winners[0]} (10 runs consistent)`);
        assert(winners[0] !== null, 'Winner is not null');
    }

    // D2: No offers → null winner
    console.log('\n📋 D2: No offers → null');
    {
        const scorer = new DynamicSupplierScore();
        const result = scorer.selectBest('EMPTY-SKU', []);
        assert(result.winner === null, 'Empty offers → winner is null');
        assert(!result.switched, 'No switch on empty offers');
    }

    // D3: Single offer → auto-win
    console.log('\n📋 D3: Single offer → auto-win');
    {
        const scorer = new DynamicSupplierScore();
        const result = scorer.selectBest('SOLO-001', [
            {
                supplierName: 'supplier_a',
                sku: 'SOLO-001',
                price: 80,
                variants: [{ sizeEU: '42', quantity: 10 }],
            }
        ]);
        assert(result.winnerSupplier === 'supplier_a', 'Single offer → jkn wins');
        assert(!result.switched, 'No switch with single offer');
        assert(result.reason.includes('Unico'), 'Reason mentions "unico fornitore"');
    }

    // D4: Preferred supplier gets bonus
    console.log('\n📋 D4: Preferred supplier bonus');
    {
        const scorer = new DynamicSupplierScore({
            weights: { price: 0.4, stock: 0.3, preference: 0.3 }
        });

        // turum is more expensive but preferred
        const result = scorer.selectBest('PREF-001', [
            {
                supplierName: 'supplier_a',
                sku: 'PREF-001',
                price: 90,
                variants: [
                    { sizeEU: '40', quantity: 5 },
                    { sizeEU: '41', quantity: 5 },
                    { sizeEU: '42', quantity: 5 },
                    { sizeEU: '43', quantity: 5 },
                ],
            },
            {
                supplierName: 'supplier_b',
                sku: 'PREF-001',
                price: 95, // slightly more expensive
                variants: [
                    { sizeEU: '40', quantity: 5 },
                    { sizeEU: '41', quantity: 5 },
                    { sizeEU: '42', quantity: 5 },
                    { sizeEU: '43', quantity: 5 },
                ],
            },
        ], { preferredSupplier: 'supplier_b' });

        // With 0.3 preference weight, turum should win despite being slightly pricier
        assert(result.winnerSupplier === 'supplier_b', 'Preferred supplier turum wins despite higher price');
    }
}


// ─── MAIN ───────────────────────────────────────────────────

async function main() {
    console.log('🧪 Test Suite — Phase 7 Audit: Edge Cases');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');

    try {
        testWhitelistEdgeCases();
        testStockDepthEdgeCases();
        testPricingEdgeCases();
        testScoringDeterminism();
    } catch (error) {
        console.error(`\n💥 Errore imprevisto: ${error.message}`);
        console.error(error.stack);
        failed++;
    }

    // Summary
    console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log(`📊 Risultati: ${passed} passati | ${failed} falliti`);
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
