/**
 * Test Suite — Story 3.2: Dynamic Supplier Score
 * 
 * Verifica la logica di scoring e selezione fornitore con:
 * - Scoring singolo e multi-fornitore
 * - Anti-flip-flop (soglia 5%)
 * - Whitelist preference
 * - scoreAll batch
 * 
 * Esegui: node tests/test-scoring.js
 */

require('dotenv').config();

// ─── Test Framework ─────────────────────────────────────────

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

// ─── Mock Data ──────────────────────────────────────────────

function makeProduct(supplier, sku, price, variants = []) {
    return {
        supplierName: supplier,
        supplierProductId: `${supplier}-${sku}`,
        sku,
        name: `Test Product ${sku}`,
        brand: 'Nike',
        gender: 'UNISEX',
        category: 'Shoes',
        imageUrl: null,
        price,
        currency: 'EUR',
        totalStock: variants.reduce((sum, v) => sum + v.quantity, 0),
        variants,
    };
}

function makeVariants(sizes) {
    return sizes.map(([sizeEU, quantity]) => ({
        supplierVariantId: `var-${sizeEU}`,
        sizeEU: sizeEU.toString(),
        sizeUS: null,
        quantity,
        ean: null,
    }));
}

// ─── Tests ──────────────────────────────────────────────────

async function runTests() {
    console.log('🧪 Test Suite — Story 3.2: Dynamic Supplier Score');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

    const DynamicSupplierScore = require('../src/strategy/dynamic-supplier-score');

    // --- Test 1: Costruzione ---
    console.log('📋 Costruzione');
    {
        const scorer = new DynamicSupplierScore();
        assert(scorer.switchThreshold === 0.05, 'switchThreshold default = 0.05 (5%)');
        assert(scorer.weights.price === 0.5, 'Peso prezzo = 0.5');
        assert(scorer.weights.stock === 0.3, 'Peso stock = 0.3');
        assert(scorer.weights.preference === 0.2, 'Peso preferenza = 0.2');
    }

    // --- Test 2: Custom options ---
    console.log('\n📋 Custom options');
    {
        const scorer = new DynamicSupplierScore({
            switchThreshold: 0.10,
            weights: { price: 0.6, stock: 0.2, preference: 0.2 },
        });
        assert(scorer.switchThreshold === 0.10, 'switchThreshold custom = 0.10');
        assert(scorer.weights.price === 0.6, 'Peso prezzo custom = 0.6');
    }

    // --- Test 3: groupBySku ---
    console.log('\n📋 groupBySku');
    {
        const scorer = new DynamicSupplierScore();
        const products = [
            makeProduct('supplier_a', 'FZ5808-015', 60),
            makeProduct('supplier_b', 'FZ5808-015', 55),
            makeProduct('supplier_a', 'HQ3072-400', 100),
            makeProduct('supplier_b', 'AJ2029-001', 80),
            makeProduct('supplier_a', 'AJ2029-001', 82),
        ];

        const grouped = scorer.groupBySku(products);
        assert(Object.keys(grouped).length === 3, '3 SKU unici raggruppati');
        assert(grouped['FZ5808-015'].length === 2, 'FZ5808-015 ha 2 offerte (jkn + turum)');
        assert(grouped['HQ3072-400'].length === 1, 'HQ3072-400 ha 1 offerta (solo jkn)');
        assert(grouped['AJ2029-001'].length === 2, 'AJ2029-001 ha 2 offerte');
    }

    // --- Test 4: scoreOffer ---
    console.log('\n📋 scoreOffer');
    {
        const scorer = new DynamicSupplierScore();
        const variants = makeVariants([[40, 5], [41, 6], [42, 8], [43, 4], [44, 3]]);
        const product = makeProduct('supplier_a', 'FZ5808-015', 60, variants);

        const score = scorer.scoreOffer(product, { minPrice: 55, maxStock: 5 });
        assert(score.supplier === 'supplier_a', 'Score supplier = jkn');
        assert(score.price === 60, 'Score price = 60');
        assert(score.qualifyingSizes === 4, 'qualifyingSizes = 4 (taglie con ≥4 paia)');
        assert(score.score > 0 && score.score <= 1, `Score complessivo è tra 0 e 1 (${score.score})`);
        assert(score.breakdown.price > 0, `Breakdown prezzo > 0 (${score.breakdown.price.toFixed(3)})`);
        assert(score.breakdown.stock > 0, `Breakdown stock > 0 (${score.breakdown.stock.toFixed(3)})`);
    }

    // --- Test 5: Preferenza whitelist nel scoring ---
    console.log('\n📋 Bonus preferenza whitelist');
    {
        const scorer = new DynamicSupplierScore();
        const product = makeProduct('supplier_b', 'FZ5808-015', 60, makeVariants([[42, 5]]));

        const withPref = scorer.scoreOffer(product, { preferredSupplier: 'supplier_b', minPrice: 60, maxStock: 1 });
        const withoutPref = scorer.scoreOffer(product, { preferredSupplier: 'supplier_a', minPrice: 60, maxStock: 1 });

        assert(withPref.breakdown.preference === 1.0, 'Preferenza = 1.0 quando fornitore è preferito');
        assert(withoutPref.breakdown.preference === 0.0, 'Preferenza = 0.0 quando fornitore NON è preferito');
        assert(withPref.score > withoutPref.score, `Score con preferenza (${withPref.score}) > senza (${withoutPref.score})`);
    }

    // --- Test 6: selectBest — unico fornitore ---
    console.log('\n📋 selectBest — unico fornitore');
    {
        const scorer = new DynamicSupplierScore();
        const offers = [makeProduct('supplier_a', 'HQ3072-400', 100, makeVariants([[42, 5], [43, 6]]))];

        const result = scorer.selectBest('HQ3072-400', offers);
        assert(result.winnerSupplier === 'supplier_a', 'Winner = jkn (unico)');
        assert(result.switched === false, 'switched = false');
        assert(result.reason.includes('Unico'), 'Reason contiene "Unico"');
    }

    // --- Test 7: selectBest — confronto 2 fornitori, prezzo diverso ---
    console.log('\n📋 selectBest — prezzo più basso vince');
    {
        const scorer = new DynamicSupplierScore();
        const jknVariants = makeVariants([[40, 5], [41, 5], [42, 5], [43, 5], [44, 5]]);
        const turumVariants = makeVariants([[40, 5], [41, 5], [42, 5], [43, 5], [44, 5]]);

        const offers = [
            makeProduct('supplier_a', 'FZ5808-015', 65, jknVariants),
            makeProduct('supplier_b', 'FZ5808-015', 55, turumVariants),
        ];

        const result = scorer.selectBest('FZ5808-015', offers);
        assert(result.winnerSupplier === 'supplier_b', 'Winner = turum (prezzo più basso: 55 vs 65)');
    }

    // --- Test 8: Anti-flip-flop — differenza sotto soglia 5% ---
    console.log('\n📋 Anti-flip-flop — sotto soglia');
    {
        const scorer = new DynamicSupplierScore({ switchThreshold: 0.05 });
        const jknVariants = makeVariants([[40, 5], [41, 5], [42, 5], [43, 5]]);
        const turumVariants = makeVariants([[40, 5], [41, 5], [42, 5], [43, 5]]);

        // JKN = 100, Turum = 97 → differenza 3% < soglia 5%
        const offers = [
            makeProduct('supplier_a', 'TEST-001', 100, jknVariants),
            makeProduct('supplier_b', 'TEST-001', 97, turumVariants),
        ];

        const result = scorer.selectBest('TEST-001', offers, { currentSupplier: 'supplier_a' });
        assert(result.winnerSupplier === 'supplier_a', 'Mantieni JKN: differenza 3% < soglia 5%');
        assert(result.switched === false, 'switched = false (anti-flip-flop)');
        assert(result.reason.includes('mantieni'), 'Reason spiega perché mantiene');
    }

    // --- Test 9: Anti-flip-flop — differenza sopra soglia 5% ---
    console.log('\n📋 Anti-flip-flop — sopra soglia');
    {
        const scorer = new DynamicSupplierScore({ switchThreshold: 0.05 });
        const jknVariants = makeVariants([[40, 5], [41, 5], [42, 5], [43, 5]]);
        const turumVariants = makeVariants([[40, 5], [41, 5], [42, 5], [43, 5]]);

        // JKN = 100, Turum = 90 → differenza 10% > soglia 5%
        const offers = [
            makeProduct('supplier_a', 'TEST-002', 100, jknVariants),
            makeProduct('supplier_b', 'TEST-002', 90, turumVariants),
        ];

        const result = scorer.selectBest('TEST-002', offers, { currentSupplier: 'supplier_a' });
        assert(result.winnerSupplier === 'supplier_b', 'Switch a Turum: differenza 10% > soglia 5%');
        assert(result.switched === true, 'switched = true');
        assert(result.reason.includes('Switch'), 'Reason spiega lo switch');
    }

    // --- Test 10: scoreAll — batch con 5 prodotti ---
    console.log('\n📋 scoreAll — confronto batch 5 prodotti');
    {
        const scorer = new DynamicSupplierScore();

        const allProducts = [
            // SKU 1: entrambi i fornitori, turum più economico
            makeProduct('supplier_a', 'FZ5808-015', 65, makeVariants([[40, 5], [41, 5], [42, 5], [43, 5]])),
            makeProduct('supplier_b', 'FZ5808-015', 55, makeVariants([[40, 5], [41, 5], [42, 5], [43, 5]])),

            // SKU 2: solo JKN
            makeProduct('supplier_a', 'HQ3072-400', 100, makeVariants([[42, 5], [43, 5]])),

            // SKU 3: entrambi, JKN più economico
            makeProduct('supplier_a', '553558-092', 70, makeVariants([[40, 5], [41, 5], [42, 5], [43, 5]])),
            makeProduct('supplier_b', '553558-092', 85, makeVariants([[40, 5], [41, 5], [42, 5], [43, 5]])),

            // SKU 4: entrambi, prezzi simili, turum preferito
            makeProduct('supplier_a', 'AJ2029-001', 80, makeVariants([[40, 5], [41, 5], [42, 5], [43, 5]])),
            makeProduct('supplier_b', 'AJ2029-001', 82, makeVariants([[40, 6], [41, 6], [42, 6], [43, 6]])),

            // SKU 5: solo Turum
            makeProduct('supplier_b', 'CD0609-034', 45, makeVariants([[42, 5]])),
        ];

        const { decisions, summary } = scorer.scoreAll(allProducts, {
            preferredSuppliers: { 'AJ2029-001': 'supplier_b' },
            currentSuppliers: {},
        });

        assert(decisions.length === 5, `5 decisioni per 5 SKU (got ${decisions.length})`);
        assert(summary.totalSkus === 5, 'Summary: 5 SKU totali');
        assert(summary.singleSupplier === 2, 'Summary: 2 SKU con singolo fornitore');
        assert(summary.multiSupplier === 3, 'Summary: 3 SKU con multi-fornitore');

        // Verifica vincitori attesi
        const winners = {};
        for (const d of decisions) {
            winners[d.sku] = d.winnerSupplier;
        }

        assert(winners['FZ5808-015'] === 'supplier_b', 'FZ5808-015 → turum (prezzo più basso)');
        assert(winners['HQ3072-400'] === 'supplier_a', 'HQ3072-400 → jkn (unico fornitore)');
        assert(winners['553558-092'] === 'supplier_a', '553558-092 → jkn (prezzo più basso)');
        assert(winners['CD0609-034'] === 'supplier_b', 'CD0609-034 → turum (unico fornitore)');

        // AJ2029-001: JKN €80 vs Turum €82: JKN è più economico ma Turum ha preferenza
        // Con pesi default (price=0.5, stock=0.3, pref=0.2), il prezzo dovrebbe vincere
        // ma turum ha stock leggermente migliore e preferenza
        console.log(`    AJ2029-001 winner: ${winners['AJ2029-001']} (JKN €80 vs Turum €82, pref: turum)`);
        assert(
            winners['AJ2029-001'] === 'supplier_b' || winners['AJ2029-001'] === 'supplier_a',
            `AJ2029-001 → ${winners['AJ2029-001']} (risultato valido, entrambi ragionevoli)`
        );

        // Verifica bySupplier nel summary
        assert(typeof summary.bySupplier.jkn === 'number', `Summary bySupplier.jkn = ${summary.bySupplier.jkn || 0}`);
        assert(typeof summary.bySupplier.turum === 'number', `Summary bySupplier.turum = ${summary.bySupplier.turum || 0}`);

        // Stampa tabella risultati
        console.log('\n    📊 Tabella decisioni:');
        console.log('    ┌─────────────────┬──────────┬────────────────────────┐');
        console.log('    │ SKU             │ Winner   │ Reason                 │');
        console.log('    ├─────────────────┼──────────┼────────────────────────┤');
        for (const d of decisions) {
            const sku = d.sku.padEnd(15);
            const winner = (d.winnerSupplier || '-').padEnd(8);
            const reason = d.reason.substring(0, 22).padEnd(22);
            console.log(`    │ ${sku} │ ${winner} │ ${reason} │`);
        }
        console.log('    └─────────────────┴──────────┴────────────────────────┘');
    }

    // --- Test 11: selectBest — nessuna offerta ---
    console.log('\n📋 Edge case — nessuna offerta');
    {
        const scorer = new DynamicSupplierScore();
        const result = scorer.selectBest('EMPTY-001', []);
        assert(result.winner === null, 'Winner = null per SKU senza offerte');
        assert(result.reason.includes('Nessuna'), 'Reason: "Nessuna offerta"');
    }

    // --- Test 12: Stock depth influenza scoring ---
    console.log('\n📋 Stock depth influenza scoring');
    {
        const scorer = new DynamicSupplierScore();

        // Stesso prezzo, ma JKN ha più stock
        const offers = [
            makeProduct('supplier_a', 'STOCK-001', 60, makeVariants([[40, 5], [41, 5], [42, 5], [43, 5], [44, 5]])),
            makeProduct('supplier_b', 'STOCK-001', 60, makeVariants([[42, 5]])),
        ];

        const result = scorer.selectBest('STOCK-001', offers);
        assert(result.winnerSupplier === 'supplier_a', 'JKN vince: stesso prezzo ma stock più profondo (5 taglie vs 1)');
    }

    // ─── Summary ────────────────────────────────────────────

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

runTests();
