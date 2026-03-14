/**
 * JsonDataLoader — Loads whitelist and pricing from JSON files in the repository.
 * 
 * JSON files live in the repository and can be edited directly
 * on GitHub.com from any browser or mobile device.
 * 
 * Expected files:
 *   data/whitelist.json → { products: [{sku, name, active, preferred_supplier, notes}] }
 *   data/pricing.json   → { products: [{sku, selling_price, min_margin, notes}] }
 * 
 * Usage:
 *   const loader = new JsonDataLoader();
 *   const { whitelist, pricing } = loader.loadAll();
 *   // whitelist e pricing sono già pronti per WhitelistFilter.loadFromArray() e PricingEngine.loadFromArray()
 */

const fs = require('fs');
const path = require('path');

class JsonDataLoader {
    /**
     * @param {object} [options]
     * @param {string} [options.dataDir='./data'] - Directory containing JSON files
     * @param {string} [options.whitelistFile='whitelist.json'] - Whitelist filename
     * @param {string} [options.pricingFile='pricing.json'] - Pricing filename
     */
    constructor(options = {}) {
        this.dataDir = path.resolve(options.dataDir || './data');
        this.whitelistFile = options.whitelistFile || 'whitelist.json';
        this.pricingFile = options.pricingFile || 'pricing.json';
    }

    /**
     * Loads a JSON file.
     * @param {string} filename
     * @returns {object} Contenuto parsed
     */
    _loadFile(filename) {
        const filePath = path.join(this.dataDir, filename);

        if (!fs.existsSync(filePath)) {
            throw new Error(
                `File not found: ${filePath}\n` +
                `Please create the file in the data/ directory.`
            );
        }

        const raw = fs.readFileSync(filePath, 'utf-8');

        try {
            return JSON.parse(raw);
        } catch (err) {
            throw new Error(
                `Invalid JSON in ${filePath}: ${err.message}\n` +
                `Please check syntax (commas, quotes, brackets).`
            );
        }
    }

    /**
     * Loads the whitelist from the JSON file.
     * @returns {Array<object>} Array of { sku, name, active, preferred_supplier, notes }
     */
    loadWhitelist() {
        const data = this._loadFile(this.whitelistFile);
        return data.products || data.prodotti || [];
    }

    /**
     * Loads the pricing table from the JSON file.
     * @returns {Array<object>} Array of { sku, selling_price, min_margin, notes }
     */
    loadPricing() {
        const data = this._loadFile(this.pricingFile);
        return data.products || data.prodotti || [];
    }

    /**
     * Loads both files and prepares them for WhitelistFilter and PricingEngine.
     * @returns {{ whitelist: Array, pricing: Array }}
     */
    loadAll() {
        return {
            whitelist: this.loadWhitelist(),
            pricing: this.loadPricing(),
        };
    }

    /**
     * Validates that both files exist and contain valid data.
     * @returns {{ valid: boolean, errors: string[], whitelistCount: number, pricingCount: number }}
     */
    validate() {
        const errors = [];
        let whitelistCount = 0;
        let pricingCount = 0;

        try {
            const w = this.loadWhitelist();
            whitelistCount = w.length;
            if (whitelistCount === 0) errors.push('Whitelist is empty (no products)');
        } catch (err) {
            errors.push(`Whitelist: ${err.message}`);
        }

        try {
            const p = this.loadPricing();
            pricingCount = p.length;
            if (pricingCount === 0) errors.push('Pricing table is empty (no products)');
        } catch (err) {
            errors.push(`Pricing: ${err.message}`);
        }

        return {
            valid: errors.length === 0,
            errors,
            whitelistCount,
            pricingCount,
        };
    }
}

module.exports = JsonDataLoader;
