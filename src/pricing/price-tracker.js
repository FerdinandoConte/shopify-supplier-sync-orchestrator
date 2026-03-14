/**
 * PriceTracker — Confronto prezzi fornitori nel tempo.
 * 
 * Traccia le variazioni di prezzo dei fornitori per ogni SKU.
 * Salva lo storico su file JSON e genera alert per variazioni significative.
 * 
 * Uso:
 *   const tracker = new PriceTracker('./data/price-history.json');
 *   tracker.load();
 *   const changes = tracker.update(currentProducts);
 *   tracker.save();
 *   const alerts = tracker.getAlerts(5); // variazioni > 5%
 */

const fs = require('fs');
const path = require('path');

class PriceTracker {
    /**
     * @param {string} [historyPath='./data/price-history.json'] - Path file storico
     */
    constructor(historyPath = './data/price-history.json') {
        this.historyPath = path.resolve(historyPath);
        this.history = {}; // { sku: { supplier, entries: [{price, date}], current, previous } }
        this.lastChanges = []; // Cambiamenti dall'ultimo update
    }

    /**
     * Carica lo storico da file.
     * @returns {boolean} true se caricato con successo
     */
    load() {
        try {
            if (fs.existsSync(this.historyPath)) {
                const data = fs.readFileSync(this.historyPath, 'utf-8');
                this.history = JSON.parse(data);
                return true;
            }
        } catch (err) {
            console.warn(`⚠️ PriceTracker: errore caricamento storico: ${err.message}`);
        }
        this.history = {};
        return false;
    }

    /**
     * Salva lo storico su file.
     */
    save() {
        const dir = path.dirname(this.historyPath);
        if (!fs.existsSync(dir)) {
            fs.mkdirSync(dir, { recursive: true });
        }
        fs.writeFileSync(this.historyPath, JSON.stringify(this.history, null, 2));
    }

    /**
     * Aggiorna lo storico con i prezzi attuali dei prodotti.
     * @param {Array} products - Prodotti normalizzati con supplierName e price
     * @returns {Array} Lista di cambiamenti rilevati
     */
    update(products) {
        const now = new Date().toISOString();
        this.lastChanges = [];

        for (const product of products) {
            const sku = (product.sku || '').toUpperCase();
            if (!sku || !product.price) continue;

            const key = `${sku}_${product.supplierName}`;
            const currentPrice = parseFloat(product.price);

            if (!this.history[key]) {
                // Primo inserimento
                this.history[key] = {
                    sku,
                    supplier: product.supplierName,
                    name: product.name,
                    entries: [{ price: currentPrice, date: now }],
                    current: currentPrice,
                    previous: null,
                };
            } else {
                const record = this.history[key];
                const lastPrice = record.current;

                if (lastPrice !== currentPrice) {
                    // Prezzo cambiato
                    record.previous = lastPrice;
                    record.current = currentPrice;
                    record.entries.push({ price: currentPrice, date: now });
                    record.name = product.name; // aggiorna nome

                    const change = currentPrice - lastPrice;
                    const changePct = lastPrice > 0 ? (change / lastPrice * 100) : 0;

                    this.lastChanges.push({
                        sku,
                        supplier: product.supplierName,
                        name: product.name,
                        previousPrice: lastPrice,
                        currentPrice,
                        change,
                        changePct: parseFloat(changePct.toFixed(2)),
                        direction: change > 0 ? 'UP' : 'DOWN',
                        date: now,
                    });
                }
            }
        }

        return this.lastChanges;
    }

    /**
     * Ritorna alert per variazioni di prezzo sopra una soglia.
     * @param {number} [thresholdPct=5] - Soglia percentuale
     * @returns {Array} Cambiamenti significativi
     */
    getAlerts(thresholdPct = 5) {
        return this.lastChanges.filter(c => Math.abs(c.changePct) >= thresholdPct);
    }

    /**
     * Ottieni lo storico prezzi di uno SKU per un fornitore.
     * @param {string} sku
     * @param {string} supplier - 'supplier_a' | 'supplier_b'
     * @returns {object|null} Record storico
     */
    getHistory(sku, supplier) {
        const key = `${(sku || '').toUpperCase()}_${supplier}`;
        return this.history[key] || null;
    }

    /**
     * Confronta i prezzi dello stesso SKU tra fornitori.
     * @param {string} sku
     * @returns {Array} Lista di {supplier, currentPrice} ordinata per prezzo
     */
    compareSuppliers(sku) {
        const upperSku = (sku || '').toUpperCase();
        const results = [];

        for (const [_key, record] of Object.entries(this.history)) {
            if (record.sku === upperSku) {
                results.push({
                    supplier: record.supplier,
                    currentPrice: record.current,
                    name: record.name,
                });
            }
        }

        return results.sort((a, b) => a.currentPrice - b.currentPrice);
    }

    /**
     * Report riassuntivo.
     * @returns {object}
     */
    summary() {
        const totalSkus = new Set(Object.values(this.history).map(r => r.sku)).size;
        const totalRecords = Object.keys(this.history).length;

        return {
            totalSkus,
            totalRecords,
            lastChanges: this.lastChanges.length,
            alerts: this.getAlerts().length,
        };
    }
}

module.exports = PriceTracker;
