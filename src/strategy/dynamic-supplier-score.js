/**
 * DynamicSupplierScore — Selezione intelligente del fornitore per ogni SKU.
 * 
 * Quando un prodotto è disponibile da più fornitori, questo modulo
 * calcola un punteggio composito per decidere il migliore.
 * 
 * Criteri di scoring (pesi configurabili):
 *   - Prezzo fornitore (più basso → punteggio più alto)
 *   - Stock depth (più taglie/quantità → punteggio più alto)
 *   - Fornitore preferito dalla whitelist (bonus)
 * 
 * Soglia anti-flip-flop (default 5%):
 *   Se il fornitore attuale è già assegnato,
 *   si cambia solo se l'alternativa ha un prezzo > 5% più basso.
 *   Questo evita cambi continui per differenze minime.
 * 
 * Uso:
 *   const scorer = new DynamicSupplierScore({ switchThreshold: 0.05 });
 *   const grouped = scorer.groupBySku(allProducts);            // da più fornitori
 *   const best = scorer.selectBest('FZ5808-015', grouped['FZ5808-015']);
 *   const results = scorer.scoreAll(allProducts, { preferredSuppliers, currentSuppliers });
 */

const { config } = require('../config');

class DynamicSupplierScore {
    /**
     * @param {object} [options]
     * @param {number} [options.switchThreshold=0.05] - Soglia cambio fornitore (0.05 = 5%)
     * @param {object} [options.weights] - Pesi per i criteri di scoring
     * @param {number} [options.weights.price=0.5] - Peso prezzo (0-1)
     * @param {number} [options.weights.stock=0.3] - Peso profondità stock (0-1)
     * @param {number} [options.weights.preference=0.2] - Peso preferenza whitelist (0-1)
     */
    constructor(options = {}) {
        this.switchThreshold = options.switchThreshold ?? config.rules.supplierSwitchThreshold ?? 0.05;
        this.weights = {
            price: options.weights?.price ?? 0.5,
            stock: options.weights?.stock ?? 0.3,
            preference: options.weights?.preference ?? 0.2,
        };
    }

    /**
     * Raggruppa prodotti per SKU. Prodotti con lo stesso SKU da fornitori diversi
     * vengono raggruppati insieme.
     * 
     * @param {Array} products - Prodotti normalizzati da più fornitori
     * @returns {Object<string, Array>} Mappa SKU → [offerte dai vari fornitori]
     */
    groupBySku(products) {
        const groups = {};

        for (const product of products) {
            const sku = (product.sku || '').toUpperCase();
            if (!sku) continue;

            if (!groups[sku]) {
                groups[sku] = [];
            }
            groups[sku].push(product);
        }

        return groups;
    }

    /**
     * Calcola il punteggio di un singolo fornitore per un prodotto.
     * 
     * @param {object} product - Prodotto normalizzato
     * @param {object} context - Contesto per scoring
     * @param {string|null} [context.preferredSupplier] - Fornitore preferito dalla whitelist
     * @param {number} [context.minPrice] - Prezzo minimo tra tutti i fornitori per questo SKU
     * @param {number} [context.maxStock] - Stock max tra tutti i fornitori per questo SKU
     * @returns {object} { supplier, score, breakdown }
     */
    scoreOffer(product, context = {}) {
        const breakdown = {};

        // 1. Punteggio prezzo: rapporto prezzo minimo / prezzo offerta
        //    Prezzo più basso → punteggio più alto (max 1.0)
        const price = product.price || 0;
        const minPrice = context.minPrice || price;
        breakdown.price = price > 0 ? minPrice / price : 0;

        // 2. Punteggio stock: basato su numero di taglie disponibili e quantità
        const variants = product.variants || [];
        const qualifyingSizes = variants.filter(v => v.quantity >= 4).length;
        const maxStock = context.maxStock || qualifyingSizes || 1;
        breakdown.stock = maxStock > 0 ? qualifyingSizes / maxStock : 0;

        // 3. Punteggio preferenza: bonus se è il fornitore preferito dalla whitelist
        const preferred = context.preferredSupplier;
        breakdown.preference = (preferred && preferred === product.supplierName) ? 1.0 : 0.0;

        // Score composito pesato
        const score =
            breakdown.price * this.weights.price +
            breakdown.stock * this.weights.stock +
            breakdown.preference * this.weights.preference;

        return {
            supplier: product.supplierName,
            score: parseFloat(score.toFixed(4)),
            price,
            qualifyingSizes,
            totalStock: product.totalStock || 0,
            breakdown,
        };
    }

    /**
     * Seleziona il miglior fornitore per uno SKU, applicando la soglia anti-flip-flop.
     * 
     * @param {string} sku
     * @param {Array} offers - Offerte da fornitori diversi per lo stesso SKU
     * @param {object} [options]
     * @param {string|null} [options.preferredSupplier] - Fornitore preferito da whitelist
     * @param {string|null} [options.currentSupplier] - Fornitore attualmente assegnato (per anti-flip-flop)
     * @returns {object} { sku, winner, scores, switched, reason }
     */
    selectBest(sku, offers, options = {}) {
        if (!offers || offers.length === 0) {
            return { sku, winner: null, scores: [], switched: false, reason: 'Nessuna offerta' };
        }

        // Caso singolo fornitore: nessun confronto
        if (offers.length === 1) {
            const score = this.scoreOffer(offers[0], {
                preferredSupplier: options.preferredSupplier,
                minPrice: offers[0].price,
                maxStock: 1,
            });

            return {
                sku,
                winner: offers[0],
                winnerSupplier: offers[0].supplierName,
                scores: [score],
                switched: false,
                reason: 'Unico fornitore disponibile',
            };
        }

        // Calcola contesto globale per normalizzazione
        const prices = offers.map(o => o.price).filter(p => p > 0);
        const minPrice = Math.min(...prices);
        const qualifyingStocks = offers.map(o => {
            const variants = o.variants || [];
            return variants.filter(v => v.quantity >= 4).length;
        });
        const maxStock = Math.max(...qualifyingStocks, 1);

        // Calcola score per ogni offerta
        const scores = offers.map(offer => this.scoreOffer(offer, {
            preferredSupplier: options.preferredSupplier,
            minPrice,
            maxStock,
        }));

        // Ordina per score decrescente
        scores.sort((a, b) => b.score - a.score);

        const bestScore = scores[0];
        const bestOffer = offers.find(o => o.supplierName === bestScore.supplier);

        // Anti-flip-flop: se c'è un fornitore attualmente assegnato, verifica la soglia
        const currentSupplier = options.currentSupplier;
        if (currentSupplier && currentSupplier !== bestScore.supplier) {
            const currentScore = scores.find(s => s.supplier === currentSupplier);
            const currentOffer = offers.find(o => o.supplierName === currentSupplier);

            if (currentScore && currentOffer) {
                // Verifica se il risparmio è sopra la soglia
                const priceDiff = (currentScore.price - bestScore.price) / currentScore.price;

                if (priceDiff < this.switchThreshold) {
                    // Differenza sotto soglia: mantieni fornitore attuale
                    return {
                        sku,
                        winner: currentOffer,
                        winnerSupplier: currentSupplier,
                        scores,
                        switched: false,
                        reason: `Differenza prezzo ${(priceDiff * 100).toFixed(1)}% < soglia ${(this.switchThreshold * 100).toFixed(0)}% → mantieni ${currentSupplier}`,
                        potentialSaving: priceDiff,
                    };
                }

                // Sopra soglia: procedi con lo switch
                return {
                    sku,
                    winner: bestOffer,
                    winnerSupplier: bestScore.supplier,
                    scores,
                    switched: true,
                    reason: `Switch ${currentSupplier} → ${bestScore.supplier}: risparmio ${(priceDiff * 100).toFixed(1)}% > soglia ${(this.switchThreshold * 100).toFixed(0)}%`,
                    saving: priceDiff,
                };
            }
        }

        return {
            sku,
            winner: bestOffer,
            winnerSupplier: bestScore.supplier,
            scores,
            switched: currentSupplier ? currentSupplier !== bestScore.supplier : false,
            reason: currentSupplier ? `Nuovo fornitore selezionato` : 'Prima assegnazione',
        };
    }

    /**
     * Scoring completo per una lista di prodotti da più fornitori.
     * 
     * @param {Array} allProducts - Tutti i prodotti normalizzati
     * @param {object} [options]
     * @param {Object<string, string>} [options.preferredSuppliers] - Mappa SKU → fornitore preferito
     * @param {Object<string, string>} [options.currentSuppliers] - Mappa SKU → fornitore attualmente assegnato
     * @returns {object} { decisions: Array, summary: object }
     */
    scoreAll(allProducts, options = {}) {
        const grouped = this.groupBySku(allProducts);
        const decisions = [];

        for (const [sku, offers] of Object.entries(grouped)) {
            const decision = this.selectBest(sku, offers, {
                preferredSupplier: options.preferredSuppliers?.[sku] || null,
                currentSupplier: options.currentSuppliers?.[sku] || null,
            });
            decisions.push(decision);
        }

        // Summary
        const summary = {
            totalSkus: decisions.length,
            singleSupplier: decisions.filter(d => d.scores.length === 1).length,
            multiSupplier: decisions.filter(d => d.scores.length > 1).length,
            switched: decisions.filter(d => d.switched).length,
            keptCurrent: decisions.filter(d => !d.switched && d.scores.length > 1).length,
            bySupplier: {},
        };

        for (const d of decisions) {
            if (d.winnerSupplier) {
                summary.bySupplier[d.winnerSupplier] = (summary.bySupplier[d.winnerSupplier] || 0) + 1;
            }
        }

        return { decisions, summary };
    }
}

module.exports = DynamicSupplierScore;
