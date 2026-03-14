/**
 * StockDepthFilter — Filtra prodotti che soddisfano i requisiti di profondità stock.
 * 
 * Regole business (da config.rules):
 *   - minSizes: numero minimo di taglie disponibili (default: 4)
 *   - minPairsPerSize: numero minimo di paia per taglia (default: 4)
 * 
 * Un prodotto passa il filtro solo se ha almeno N taglie,
 * ciascuna con almeno M paia in stock.
 * 
 * Uso:
 *   const filter = new StockDepthFilter({ minSizes: 4, minPairsPerSize: 4 });
 *   const filtered = filter.apply(products);
 *   const result = filter.analyze(product); // { passes, qualifyingSizes, totalQualifyingStock, ... }
 */

class StockDepthFilter {
    /**
     * @param {object} rules - Regole di filtraggio
     * @param {number} [rules.minSizes=4] - Taglie minime richieste
     * @param {number} [rules.minPairsPerSize=4] - Paia minime per taglia
     */
    constructor(rules = {}) {
        this.minSizes = rules.minSizes || 4;
        this.minPairsPerSize = rules.minPairsPerSize || 4;
    }

    /**
     * Analizza un singolo prodotto e ritorna il dettaglio del filtro.
     * @param {object} product - Prodotto normalizzato (formato standard)
     * @returns {object} Risultato analisi
     */
    analyze(product) {
        const variants = product.variants || [];

        // Varianti che passano il requisito minimo di paia
        const qualifyingVariants = variants.filter(v => v.quantity >= this.minPairsPerSize);

        // Taglie uniche che passano
        const qualifyingSizes = [...new Set(qualifyingVariants.map(v => v.sizeEU || v.sizeUS))];

        // Stock totale solo delle varianti qualificate
        const totalQualifyingStock = qualifyingVariants.reduce((sum, v) => sum + v.quantity, 0);

        const passes = qualifyingSizes.length >= this.minSizes;

        return {
            passes,
            totalSizes: variants.length,
            qualifyingSizes: qualifyingSizes.length,
            qualifyingSizesList: qualifyingSizes,
            totalStock: product.totalStock || 0,
            totalQualifyingStock,
            minSizesRequired: this.minSizes,
            minPairsRequired: this.minPairsPerSize,
        };
    }

    /**
     * Filtra una lista di prodotti, ritornando solo quelli che passano.
     * @param {Array} products - Lista prodotti normalizzati
     * @returns {Array} Prodotti che passano il filtro
     */
    apply(products) {
        return products.filter(p => this.analyze(p).passes);
    }

    /**
     * Filtra e ritorna dettagli completi (prodotto + analisi).
     * @param {Array} products - Lista prodotti normalizzati
     * @returns {Array<{product: object, analysis: object}>} Prodotti con analisi
     */
    applyWithDetails(products) {
        const results = [];
        for (const product of products) {
            const analysis = this.analyze(product);
            if (analysis.passes) {
                results.push({ product, analysis });
            }
        }
        return results;
    }

    /**
     * Produce un report riassuntivo del filtraggio.
     * @param {Array} products - Lista prodotti da analizzare
     * @returns {object} Summary con totali, passati, filtrati, etc.
     */
    summary(products) {
        let passed = 0;
        let filtered = 0;

        for (const product of products) {
            if (this.analyze(product).passes) {
                passed++;
            } else {
                filtered++;
            }
        }

        return {
            total: products.length,
            passed,
            filtered,
            passRate: products.length > 0 ? (passed / products.length * 100).toFixed(1) + '%' : '0%',
            rules: {
                minSizes: this.minSizes,
                minPairsPerSize: this.minPairsPerSize,
            },
        };
    }
}

module.exports = StockDepthFilter;
