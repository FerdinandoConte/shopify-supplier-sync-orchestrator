/**
 * PricingEngine — Applies retail pricing rules to supplier products.
 *
 * Loads a pricing table (from JSON) and enriches each product with:
 *   - retailPrice  : final selling price on Shopify
 *   - costPrice    : supplier wholesale price
 *   - margin       : retailPrice - costPrice
 *   - priceSource  : 'catalog' (from pricing table) | 'markup' (default multiplier)
 *
 * If a SKU is not found in the pricing table, a configurable default
 * markup multiplier is applied (default: 1.5x = +50%).
 *
 * Usage:
 *   const engine = new PricingEngine({ defaultMarkup: 1.6 });
 *   engine.loadFromArray(pricingData);
 *   const priced = engine.applyPricingBatch(products);
 */

class PricingEngine {
    /**
     * @param {object} [options]
     * @param {number} [options.defaultMarkup=1.5] - Multiplier applied when SKU has no catalog price
     */
    constructor(options = {}) {
        this.defaultMarkup = options.defaultMarkup || 1.5;
        this.catalog = new Map(); // sku (uppercase) → { sellingPrice, minMargin }
    }

    /**
     * Loads the pricing catalog from an array of pricing records.
     * @param {Array<object>} pricingData - Array of { sku, selling_price, min_margin }
     */
    loadFromArray(pricingData) {
        this.catalog.clear();
        for (const entry of pricingData) {
            if (entry.sku) {
                this.catalog.set(entry.sku.toUpperCase(), {
                    sellingPrice: parseFloat(entry.selling_price) || parseFloat(entry.prezzo_vendita) || null,
                    minMargin: parseFloat(entry.min_margin) || parseFloat(entry.margine_minimo) || 0,
                });
            }
        }
    }

    /**
     * Applies pricing to a single product.
     * @param {object} product - Normalized supplier product
     * @returns {object} Product enriched with retailPrice, costPrice, margin, priceSource
     */
    applyPricing(product) {
        const costPrice = parseFloat(product.price) || 0;
        const entry = this.catalog.get((product.sku || '').toUpperCase());

        let retailPrice;
        let minMargin = 0;
        let priceSource;

        if (entry && entry.sellingPrice) {
            retailPrice = entry.sellingPrice;
            minMargin = entry.minMargin;
            priceSource = 'catalog';
        } else {
            retailPrice = parseFloat((costPrice * this.defaultMarkup).toFixed(2));
            priceSource = 'markup';
        }

        const margin = parseFloat((retailPrice - costPrice).toFixed(2));

        return {
            ...product,
            retailPrice,
            costPrice,
            margin,
            minMargin,
            priceSource,
        };
    }

    /**
     * Applies pricing to a batch of products.
     * @param {Array<object>} products
     * @returns {Array<object>} Enriched products
     */
    applyPricingBatch(products) {
        return products.map(p => this.applyPricing(p));
    }

    /**
     * Checks whether a priced product meets its minimum margin threshold.
     * @param {object} product - Output of applyPricing()
     * @returns {boolean}
     */
    hasMinimumMargin(product) {
        if (!product.minMargin) return true;
        return product.margin >= product.minMargin;
    }

    /**
     * Returns a summary of a priced batch.
     * @param {Array<object>} pricedProducts
     * @returns {object} { fromCatalog, fromMarkup, avgMargin, belowMinMargin }
     */
    summary(pricedProducts) {
        if (pricedProducts.length === 0) {
            return { fromCatalog: 0, fromMarkup: 0, avgMargin: 0, belowMinMargin: 0 };
        }

        const fromCatalog = pricedProducts.filter(p => p.priceSource === 'catalog').length;
        const fromMarkup = pricedProducts.filter(p => p.priceSource === 'markup').length;
        const totalMargin = pricedProducts.reduce((sum, p) => sum + (p.margin || 0), 0);
        const avgMargin = parseFloat((totalMargin / pricedProducts.length).toFixed(2));
        const belowMinMargin = pricedProducts.filter(p => !this.hasMinimumMargin(p)).length;

        return { fromCatalog, fromMarkup, avgMargin, belowMinMargin };
    }
}

module.exports = PricingEngine;
