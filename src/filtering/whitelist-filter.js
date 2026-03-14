/**
 * WhitelistFilter — Filters products based on an approved SKU whitelist.
 * 
 * Il foglio "Whitelist" contiene gli SKU dei prodotti autorizzati alla vendita.
 * Solo i prodotti presenti nella whitelist e marcati come "attivo" passano.
 * 
 * Struttura foglio attesa:
 *   | sku | nome | attivo | fornitore_preferito | note |
 *   |-----|------|--------|---------------------|------|
 *   | FZ5808-015 | Nike Air Max 1 | SI | jkn | Bestseller |
 *   | HQ3072-400 | Nike Zoom Field Jaxx | SI | turum | |
 *   | CD0609-034 | Nike Air Max Plus | NO | | Sospeso |
 * 
 * Uso:
 *   const filter = new WhitelistFilter();
 *   const filtered = filter.apply(products);
 *   const info = filter.getSkuInfo('FZ5808-015');
 */

class WhitelistFilter {
    constructor() {
        this.whitelist = new Map(); // Map<sku, {attivo, fornitorePreferito, nome, note}>
        this.loaded = false;
    }

    /**
     * @returns {Promise<number>} Numero di SKU caricati
     */

    /**
     * Carica la whitelist da un array di oggetti (per test o import manuale).
     * @param {Array<object>} rows - Array di {sku, nome, attivo, fornitore_preferito, note}
     * @returns {number} Numero di SKU caricati
     */
    loadFromArray(rows) {
        return this._parseRows(rows);
    }

    /**
     * @private
     */
    _parseRows(rows) {
        this.whitelist.clear();

        for (const row of rows) {
            const sku = (row.sku || '').trim().toUpperCase();
            if (!sku) continue;

            const attivo = (row.attivo || '').toUpperCase();
            const isActive = attivo === 'SI' || attivo === 'SÌ' || attivo === 'YES' || attivo === '1' || attivo === 'TRUE';

            this.whitelist.set(sku, {
                attivo: isActive,
                fornitorePreferito: (row.fornitore_preferito || '').toLowerCase().trim() || null,
                nome: row.nome || row.name || '',
                note: row.note || '',
            });
        }

        this.loaded = true;
        return this.whitelist.size;
    }

    /**
     * Filtra i prodotti: solo quelli nella whitelist E attivi.
     * @param {Array} products - Prodotti normalizzati
     * @returns {Array} Prodotti che passano
     */
    apply(products) {
        if (!this.loaded) throw new Error('Whitelist not loaded. Call loadFromArray() first.');

        return products.filter(p => {
            const sku = (p.sku || '').toUpperCase();
            const entry = this.whitelist.get(sku);
            return entry && entry.attivo;
        });
    }

    /**
     * Verifica se un SKU è in whitelist e attivo.
     * @param {string} sku
     * @returns {boolean}
     */
    isAllowed(sku) {
        const entry = this.whitelist.get((sku || '').toUpperCase());
        return entry ? entry.attivo : false;
    }

    /**
     * Ottieni info dettagliate su uno SKU dalla whitelist.
     * @param {string} sku
     * @returns {object|null}
     */
    getSkuInfo(sku) {
        return this.whitelist.get((sku || '').toUpperCase()) || null;
    }

    /**
     * Ritorna il fornitore preferito per uno SKU.
     * @param {string} sku
     * @returns {string|null} 'supplier_a', 'supplier_b', o null
     */
    getPreferredSupplier(sku) {
        const entry = this.whitelist.get((sku || '').toUpperCase());
        return entry ? entry.fornitorePreferito : null;
    }

    /**
     * Genera un report della whitelist.
     * @returns {object}
     */
    summary() {
        let active = 0;
        let inactive = 0;
        const bySupplier = {};

        for (const [, entry] of this.whitelist) {
            if (entry.attivo) {
                active++;
                const sup = entry.fornitorePreferito || 'nessuno';
                bySupplier[sup] = (bySupplier[sup] || 0) + 1;
            } else {
                inactive++;
            }
        }

        return {
            total: this.whitelist.size,
            active,
            inactive,
            bySupplier,
        };
    }
}

module.exports = WhitelistFilter;
