/**
 * Test Story 2.3 — Price Tracker
 * 
 * Verifica:
 * 1. PriceTracker si istanzia correttamente
 * 2. update() rileva nuovi prodotti
 * 3. update() rileva variazioni di prezzo
 * 4. getAlerts() filtra per soglia
 * 5. compareSuppliers() confronta prezzi tra fornitori
 * 6. save() e load() persistono lo storico
 * 7. summary() genera report
 */

const PriceTracker = require('../src/pricing/price-tracker');
const path = require('path');
const fs = require('fs');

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

    // File temporaneo per i test
    const tempPath = path.join(__dirname, '../data/test-price-history.json');

    // Cleanup iniziale
    if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);

    const tracker = new PriceTracker(tempPath);

    // === ISTANZA ===
    console.log('\n🏗️  ISTANZA TEST');

    test('PriceTracker si istanzia correttamente', () => {
        if (!tracker.historyPath) throw new Error('historyPath mancante');
        if (typeof tracker.history !== 'object') throw new Error('history non è un oggetto');
    });

    // === PRIMO UPDATE (nuovi prodotti) ===
    console.log('\n📊 PRIMO UPDATE');

    const productsDay1 = [
        { sku: 'FZ5808-015', name: 'Nike Air Max 1', price: 82, supplierName: 'supplier_a' },
        { sku: 'FZ5808-015', name: 'Nike Air Max 1', price: 85, supplierName: 'supplier_b' },
        { sku: 'HQ3072-400', name: 'Nike Zoom Field Jaxx', price: 95, supplierName: 'supplier_b' },
        { sku: '553558-092', name: 'Jordan 1 Low', price: 65, supplierName: 'supplier_a' },
    ];

    test('update() Day 1: rileva 4 nuovi prodotti, 0 cambiamenti', () => {
        const changes = tracker.update(productsDay1);
        if (changes.length !== 0) throw new Error(`Attesi 0 cambiamenti (primo insert), ottenuti ${changes.length}`);
        const summaryResult = tracker.summary();
        if (summaryResult.totalRecords !== 4) throw new Error(`Attesi 4 record, ottenuti ${summaryResult.totalRecords}`);
        console.log(`      → ${summaryResult.totalRecords} record, ${summaryResult.totalSkus} SKU unici`);
    });

    // === SECONDO UPDATE (variazioni prezzo) ===
    console.log('\n📈 SECONDO UPDATE (variazioni prezzo)');

    const productsDay2 = [
        { sku: 'FZ5808-015', name: 'Nike Air Max 1', price: 78, supplierName: 'supplier_a' },     // -4€ (-4.9%)
        { sku: 'FZ5808-015', name: 'Nike Air Max 1', price: 95, supplierName: 'supplier_b' },    // +10€ (+11.8%)
        { sku: 'HQ3072-400', name: 'Nike Zoom Field Jaxx', price: 90, supplierName: 'supplier_b' }, // -5€ (-5.3%)
        { sku: '553558-092', name: 'Jordan 1 Low', price: 65, supplierName: 'supplier_a' },        // invariato
    ];

    test('update() Day 2: rileva 3 cambiamenti di prezzo', () => {
        const changes = tracker.update(productsDay2);
        if (changes.length !== 3) throw new Error(`Attesi 3 cambiamenti, ottenuti ${changes.length}`);
        console.log('      → Cambiamenti:');
        changes.forEach(c => {
            console.log(`        ${c.sku} (${c.supplier}): €${c.previousPrice} → €${c.currentPrice} (${c.changePct > 0 ? '+' : ''}${c.changePct}%) ${c.direction}`);
        });
    });

    // === ALERTS ===
    console.log('\n🚨 ALERTS');

    test('getAlerts(5) filtra variazioni ≥5%', () => {
        const alerts = tracker.getAlerts(5);
        if (alerts.length !== 2) throw new Error(`Attesi 2 alert (>5%), ottenuti ${alerts.length}`);
        console.log(`      → ${alerts.length} alert significativi:`);
        alerts.forEach(a => {
            console.log(`        ⚠️ ${a.sku} (${a.supplier}): ${a.changePct > 0 ? '+' : ''}${a.changePct}%`);
        });
    });

    test('getAlerts(10) filtra variazioni ≥10%', () => {
        const alerts = tracker.getAlerts(10);
        if (alerts.length !== 1) throw new Error(`Atteso 1 alert (>10%), ottenuti ${alerts.length}`);
        console.log(`      → ${alerts.length} alert critico: ${alerts[0].sku} (${alerts[0].supplier}) ${alerts[0].changePct}%`);
    });

    // === CONFRONTO FORNITORI ===
    console.log('\n🔄 CONFRONTO FORNITORI');

    test('compareSuppliers("FZ5808-015") confronta JKN vs Turum', () => {
        const comparison = tracker.compareSuppliers('FZ5808-015');
        if (comparison.length !== 2) throw new Error(`Attesi 2 fornitori, ottenuti ${comparison.length}`);
        console.log(`      → ${comparison[0].supplier}: €${comparison[0].currentPrice} (più economico)`);
        console.log(`      → ${comparison[1].supplier}: €${comparison[1].currentPrice}`);
        if (comparison[0].currentPrice > comparison[1].currentPrice) {
            throw new Error('Non ordinato per prezzo crescente');
        }
    });

    // === STORICO ===
    console.log('\n💾 PERSISTENZA');

    test('save() salva e load() ricarica storico', () => {
        tracker.save();
        if (!fs.existsSync(tempPath)) throw new Error('File non creato');

        const tracker2 = new PriceTracker(tempPath);
        const loaded = tracker2.load();
        if (!loaded) throw new Error('Caricamento fallito');

        const history = tracker2.getHistory('FZ5808-015', 'supplier_a');
        if (!history) throw new Error('Storico FZ5808-015 non trovato');
        if (history.current !== 78) throw new Error(`Prezzo attuale atteso 78, ottenuto ${history.current}`);
        if (history.entries.length !== 2) throw new Error(`Attese 2 entries, ottenute ${history.entries.length}`);
        console.log(`      → Storico: ${history.entries.length} entries, current: €${history.current}`);
    });

    // === SUMMARY ===
    console.log('\n📊 SUMMARY');

    test('summary() genera report corretto', () => {
        const report = tracker.summary();
        if (report.totalSkus !== 3) throw new Error(`totalSkus: ${report.totalSkus}`);
        if (report.totalRecords !== 4) throw new Error(`totalRecords: ${report.totalRecords}`);
        console.log(`      → ${report.totalSkus} SKU, ${report.totalRecords} record, ${report.lastChanges} cambiamenti, ${report.alerts} alert`);
    });

    // Cleanup
    if (fs.existsSync(tempPath)) fs.unlinkSync(tempPath);
    const dataDir = path.dirname(tempPath);
    if (fs.existsSync(dataDir) && fs.readdirSync(dataDir).length === 0) {
        fs.rmdirSync(dataDir);
    }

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
