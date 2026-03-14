/**
 * SyncOrchestrator — Coordina l'intera pipeline di sincronizzazione.
 * 
 * Pipeline:
 *   1. Load config (whitelist + pricing from JSON)
 *   2. Fetch products from all enabled suppliers
 *   3. Filter: whitelist → stock depth
 *   4. Apply pricing
 *   5. Supplier scoring (DynamicSupplierScore)
 *   6. Sync to Shopify (create/update products + inventory)
 * 
 * Modes:
 *   --dry-run     Simulates sync without writing to Shopify (default)
 *   --live        Executes a real sync (use with caution)
 *   --limit N     Limits to N products for quick testing
 *
 * Usage:
 *   node src/sync-orchestrator.js --dry-run
 *   node src/sync-orchestrator.js --dry-run --limit 20
 */

const { config } = require('./config');
const SupplierA = require('./suppliers/supplier-a');
const SupplierB = require('./suppliers/supplier-b');
const WhitelistFilter = require('./filtering/whitelist-filter');
const StockDepthFilter = require('./filtering/stock-depth-filter');
const PricingEngine = require('./pricing/pricing-engine');
const JsonDataLoader = require('./pricing/json-loader');
const DynamicSupplierScore = require('./strategy/dynamic-supplier-score');
const ShopifyAPI = require('./shopify-api');


class SyncOrchestrator {
    /**
     * @param {object} [options]
     * @param {boolean} [options.dryRun=true] - Dry run mode
     * @param {number} [options.limit] - Limit products for testing
     * @param {boolean} [options.skipShopify=false] - Skip Shopify sync (for pipeline testing)
     */
    constructor(options = {}) {
        this.dryRun = options.dryRun ?? config.dryRun ?? true;
        this.limit = options.limit || null;
        this.skipShopify = options.skipShopify || false;
        // Execution stats
        this.stats = {
            startTime: null,
            endTime: null,
            suppliers: {},
            totalFetched: 0,
            afterWhitelist: 0,
            afterStockFilter: 0,
            afterPricing: 0,
            skusScored: 0,
            shopifyUpdated: 0,
            shopifyCreated: 0,
            shopifySkipped: 0,
            errors: [],
        };
    }

    /**
     * Runs the full synchronization pipeline.
     * @returns {Promise<object>} Full result with stats and decisions
     */
    async run() {
        this.stats.startTime = Date.now();
        this._log('🚀', `Starting sync orchestrator ${this.dryRun ? '[DRY RUN]' : '[LIVE]'}`);

        if (this.dryRun) {
            this._log('⚠️', 'DRY RUN MODE — no changes will be made to Shopify');
        }

        try {
            // ─── Step 1: Carica configurazione ──────────────────
            this._log('📋', 'Step 1: Loading configuration...');
            const { whitelist, pricing } = this._loadConfig();

            // ─── Step 2: Fetch da fornitori ─────────────────────
            this._log('📦', 'Step 2: Fetching products from suppliers...');
            const allProducts = await this._fetchFromSuppliers();

            if (allProducts.length === 0) {
                this._log('⚠️', 'No products fetched from suppliers. Exiting.');
                return this._buildResult([]);
            }

            // ─── Step 3: Filtri ─────────────────────────────────
            this._log('🔍', 'Step 3: Applying filters...');
            const { filtered, whitelistFilter } = this._applyFilters(allProducts, whitelist);

            if (filtered.length === 0) {
                this._log('⚠️', 'No products passed the filters. Exiting.');
                return this._buildResult([]);
            }

            // ─── Step 4: Pricing ────────────────────────────────
            this._log('💰', 'Step 4: Applying pricing...');
            const priced = this._applyPricing(filtered, pricing);

            // ─── Step 5: Scoring fornitori ──────────────────────
            this._log('🎯', 'Step 5: Scoring and selecting suppliers...');
            const decisions = this._scoreSuppliers(priced, whitelistFilter);

            // ─── Step 6: Sync Shopify ───────────────────────────
            this._log('🛍️', 'Step 6: Syncing to Shopify...');
            await this._syncToShopify(decisions);

            // ─── Risultato finale ───────────────────────────────
            return this._buildResult(decisions);

        } catch (error) {
            this.stats.errors.push(error.message);
            this._log('❌', `Errore: ${error.message}`);


            throw error;
        } finally {
            this.stats.endTime = Date.now();
            this._printSummary();

        }
    }

    // ─── Step 1: Config ─────────────────────────────────────

    _loadConfig() {
        const loader = new JsonDataLoader();
        const validation = loader.validate();

        if (!validation.valid) {
            throw new Error(`Invalid configuration: ${validation.errors.join(', ')}`);
        }

        const { whitelist, pricing } = loader.loadAll();
        this._log('  ✓', `Whitelist: ${whitelist.length} products | Pricing: ${pricing.length} products`);
        return { whitelist, pricing };
    }

    // ─── Step 2: Fetch ──────────────────────────────────────

    async _fetchFromSuppliers() {
        const allProducts = [];
        const suppliers = [];

        // Inizializza fornitori abilitati
        if (config.suppliers.supplier_a.enabled && config.suppliers.supplier_a.apiKey) {
            suppliers.push(new SupplierA(config.suppliers.supplier_a));
        }
        if (config.suppliers.supplier_b.enabled && config.suppliers.supplier_b.email) {
            suppliers.push(new SupplierB(config.suppliers.supplier_b));
        }

        if (suppliers.length === 0) {
            throw new Error('No supplier enabled or configured');
        }

        this._log('  ℹ', `Enabled suppliers: ${suppliers.map(s => s.name).join(', ')}`);

        for (const supplier of suppliers) {
            try {
                this._log('  ⏳', `Fetching from ${supplier.name}...`);
                const fetchOptions = {};

                // Limita per test rapidi
                if (this.limit) {
                    if (supplier.name === 'supplier_a') {
                        fetchOptions.maxPages = 1;
                        fetchOptions.pageSize = this.limit;
                    } else {
                        fetchOptions.limit = this.limit;
                    }
                }

                const products = await supplier.fetchProducts(fetchOptions);
                allProducts.push(...products);

                this.stats.suppliers[supplier.name] = products.length;
                this._log('  ✓', `${supplier.name}: ${products.length} prodotti`);

            } catch (error) {
                this.stats.errors.push(`${supplier.name}: ${error.message}`);
                this._log('  ✗', `${supplier.name}: errore — ${error.message}`);
                // Continua con gli altri fornitori
            }
        }

        this.stats.totalFetched = allProducts.length;
        this._log('  ✓', `Total products from suppliers: ${allProducts.length}`);
        return allProducts;
    }

    // ─── Step 3: Filtri ─────────────────────────────────────

    _applyFilters(products, whitelistData) {
        // Whitelist filter
        const whitelistFilter = new WhitelistFilter();
        whitelistFilter.loadFromArray(whitelistData);

        const afterWhitelist = whitelistFilter.apply(products);
        this.stats.afterWhitelist = afterWhitelist.length;
        this._log('  ✓', `Whitelist: ${products.length} → ${afterWhitelist.length} products`);

        // Stock depth filter
        const stockFilter = new StockDepthFilter(config.rules);
        const afterStock = stockFilter.apply(afterWhitelist);
        this.stats.afterStockFilter = afterStock.length;
        this._log('  ✓', `Stock depth (≥${config.rules.minSizes} taglie, ≥${config.rules.minPairsPerSize} pairs): ${afterWhitelist.length} → ${afterStock.length} prodotti`);

        return { filtered: afterStock, whitelistFilter };
    }

    // ─── Step 4: Pricing ────────────────────────────────────

    _applyPricing(products, pricingData) {
        const pricing = new PricingEngine();
        pricing.loadFromArray(pricingData);

        const priced = pricing.applyPricingBatch(products);
        this.stats.afterPricing = priced.length;

        const summary = pricing.summary(priced);
        this._log('  ✓', `Pricing: ${summary.fromCatalog} from catalog, ${summary.fromMarkup} with default markup`);
        this._log('  ✓', `Average margin: €${summary.avgMargin} | Below minimum: ${summary.belowMinMargin}`);

        // Log prodotti sotto margine
        for (const p of priced) {
            if (!pricing.hasMinimumMargin(p)) {
                this._log('  ⚠️', `Low margin: ${p.sku} — costo €${p.costPrice} → vendita €${p.retailPrice} (margine €${p.margin})`);
            }
        }

        return priced;
    }

    // ─── Step 5: Scoring ────────────────────────────────────

    _scoreSuppliers(products, whitelistFilter) {
        const scorer = new DynamicSupplierScore();

        // Costruisci mappa preferenze da whitelist
        const preferredSuppliers = {};
        for (const product of products) {
            const pref = whitelistFilter.getPreferredSupplier(product.sku);
            if (pref) {
                preferredSuppliers[product.sku.toUpperCase()] = pref;
            }
        }

        const { decisions, summary } = scorer.scoreAll(products, {
            preferredSuppliers,
            currentSuppliers: {}, // Phase 8: load from Shopify tags for anti-flip-flop
        });

        this.stats.skusScored = summary.totalSkus;
        this._log('  ✓', `${summary.totalSkus} SKUs evaluated | ${summary.multiSupplier} multi-supplier | ${summary.switched} switch`);

        if (Object.keys(summary.bySupplier).length > 0) {
            this._log('  ℹ', `Distribution: ${Object.entries(summary.bySupplier).map(([k, v]) => `${k}: ${v}`).join(' | ')}`);
        }

        // Log dettagli decisioni
        for (const d of decisions) {
            const winner = d.winner;
            if (winner) {
                const priceInfo = winner.retailPrice ? ` → €${winner.retailPrice}` : '';
                this._log('  📌', `${d.sku} → ${d.winnerSupplier} (€${winner.price}${priceInfo}) — ${d.reason}`);
            }
        }

        return decisions;
    }

    // ─── Step 6: Shopify Sync ───────────────────────────────

    async _syncToShopify(decisions) {
        if (this.skipShopify) {
            this._log('  ⏭️', 'Skipping Shopify sync (test mode)');
            this.stats.shopifySkipped = decisions.length;
            return;
        }

        const shopify = new ShopifyAPI();
        const validDecisions = decisions.filter(d => d.winner);

        if (validDecisions.length === 0) {
            this._log('  ℹ', 'No products to sync');
            return;
        }

        // Fetch current Shopify products for comparison
        this._log('  ⏳', 'Fetching Shopify inventory...');
        const inventoryMap = await shopify.buildInventoryMap();
        this._log('  ✓', `${inventoryMap.size} SKUs currently in Shopify`);

        // Fetch locations
        const locations = await shopify.getLocations();
        if (locations.length === 0) {
            throw new Error('No location found in Shopify');
        }
        const locationId = locations[0].id;

        for (const decision of validDecisions) {
            const product = decision.winner;
            const sku = product.sku;
            const existing = inventoryMap.get(sku);

            if (existing) {
                // ─── Prodotto esiste: aggiorna inventario ───
                const newQty = product.totalStock;
                const oldQty = existing.currentQuantity || 0;

                if (newQty !== oldQty) {
                    if (this.dryRun) {
                        this._log('  [DRY]', `${sku}: ${oldQty} → ${newQty} pairs`);
                        this.stats.shopifySkipped++;
                    } else {
                        try {
                            await shopify.updateInventoryLevel(existing.inventoryItemId, locationId, newQty);
                            this.stats.shopifyUpdated++;
                        } catch (err) {
                            this.stats.errors.push(`Update ${sku}: ${err.message}`);
                            this._log('  ✗', `${sku}: update error — ${err.message}`);
                        }
                    }

                    // Aggiorna prezzo variante se abbiamo retailPrice
                    if (product.retailPrice && !this.dryRun) {
                        try {
                            await shopify.updateVariant(existing.variantId, {
                                price: product.retailPrice.toString(),
                            });
                        } catch (err) {
                            this._log('  ⚠️', `${sku}: update error prezzo — ${err.message}`);
                        }
                    } else if (product.retailPrice && this.dryRun) {
                        this._log('  [DRY]', `${sku}: prezzo → €${product.retailPrice}`);
                    }
                } else {
                    this._log('  ═', `${sku}: no change (${oldQty} pairs)`);
                }

                // Aggiorna tags fornitore
                if (!this.dryRun) {
                    try {
                        const currentTags = existing.tags.filter(t => !t.startsWith('supplier:'));
                        currentTags.push(`supplier:${decision.winnerSupplier}`);
                        await shopify.updateProductTags(existing.productId, currentTags.join(', '));
                    } catch (err) {
                        this._log('  ⚠️', `${sku}: update error tags — ${err.message}`);
                    }
                }
            } else {
                // ─── Prodotto non esiste: crea (se non dry-run) ───
                if (this.dryRun) {
                    this._log('  [DRY]', `${sku}: NEW — ${product.name} (€${product.retailPrice || product.price})`);
                    this.stats.shopifySkipped++;
                } else {
                    try {
                        // Deduplicate variants with the same EU size (summing quantities)
                        const variantMap = new Map();
                        for (const v of (product.variants || [])) {
                            if (v.quantity > 0 && v.sizeEU) {
                                const key = v.sizeEU;
                                if (variantMap.has(key)) {
                                    const existing = variantMap.get(key);
                                    existing.quantity += v.quantity;
                                    if (!existing.ean && v.ean) existing.ean = v.ean;
                                } else {
                                    variantMap.set(key, { sizeEU: v.sizeEU, quantity: v.quantity, ean: v.ean || null });
                                }
                            }
                        }

                        const variants = Array.from(variantMap.values())
                            .map(v => ({
                                option1: v.sizeEU,
                                price: (product.retailPrice || product.price).toString(),
                                sku: product.sku,
                                barcode: v.ean || null, // EAN from supplier
                                inventory_quantity: v.quantity,
                                inventory_management: 'shopify',
                            }));

                        if (variants.length > 0) {
                            const newProduct = await shopify.createProduct({
                                title: product.name,
                                vendor: product.brand,
                                product_type: product.category,
                                tags: `supplier:${decision.winnerSupplier}, dropshipping`,
                                status: 'draft', // Safety: created as draft
                                options: [{ name: 'Size' }],
                                variants,
                                // No images: user uploads them manually on Shopify
                            });
                            this.stats.shopifyCreated++;
                            this._log('  ✓', `${sku}: CREATED (ID: ${newProduct.id}, ${variants.length} variants, status: draft)`);
                        }
                    } catch (err) {
                        this.stats.errors.push(`Create ${sku}: ${err.message}`);
                        this._log('  ✗', `${sku}: creation error — ${err.message}`);
                    }
                }
            }
        }
    }

    // ─── Helpers ─────────────────────────────────────────────

    _log(emoji, message) {
        const timestamp = new Date().toISOString().substring(11, 19);
        console.log(`[${timestamp}] ${emoji} ${message}`);
    }

    _buildResult(decisions) {
        const duration = ((this.stats.endTime || Date.now()) - this.stats.startTime) / 1000;

        return {
            success: this.stats.errors.length === 0,
            dryRun: this.dryRun,
            duration: `${duration.toFixed(1)}s`,
            stats: this.stats,
            decisions: decisions.map(d => ({
                sku: d.sku,
                supplier: d.winnerSupplier,
                price: d.winner?.price,
                retailPrice: d.winner?.retailPrice,
                reason: d.reason,
            })),
        };
    }

    _printSummary() {
        const duration = ((this.stats.endTime || Date.now()) - this.stats.startTime) / 1000;

        console.log('\n═══════════════════════════════════════════');
        console.log('  📊 SYNC SUMMARY');
        console.log('═══════════════════════════════════════════');
        console.log(`  ⏱️  Duration: ${duration.toFixed(1)}s`);
        console.log(`  📦 Products from suppliers: ${this.stats.totalFetched}`);

        for (const [supplier, count] of Object.entries(this.stats.suppliers)) {
            console.log(`     └─ ${supplier}: ${count}`);
        }

        console.log(`  🔍 After whitelist: ${this.stats.afterWhitelist}`);
        console.log(`  📏 After stock filter: ${this.stats.afterStockFilter}`);
        console.log(`  🎯 SKUs evaluated: ${this.stats.skusScored}`);

        if (this.dryRun) {
            console.log(`  🛍️  Shopify: ${this.stats.shopifySkipped} skipped (dry-run)`);
        } else {
            console.log(`  🛍️  Shopify: ${this.stats.shopifyCreated} creati | ${this.stats.shopifyUpdated} aggiornati`);
        }

        if (this.stats.errors.length > 0) {
            console.log(`  ❌ Errors: ${this.stats.errors.length}`);
            for (const err of this.stats.errors) {
                console.log(`     └─ ${err}`);
            }
        }

        console.log('═══════════════════════════════════════════\n');
    }
}

// ─── CLI Entry Point ────────────────────────────────────────

if (require.main === module) {
    const args = process.argv.slice(2);

    const isDryRun = !args.includes('--live');
    const limitIdx = args.indexOf('--limit');
    const limit = limitIdx >= 0 ? parseInt(args[limitIdx + 1], 10) : null;

    const orchestrator = new SyncOrchestrator({
        dryRun: isDryRun,
        limit: limit, // Default: no limit (all products)
    });

    orchestrator.run()
        .then(result => {
            if (result.success) {
                console.log('✅ Sync completed successfully');
            } else {
                console.log('⚠️ Sync completed with errors');
            }
            process.exit(result.success ? 0 : 1);
        })
        .catch(error => {
            console.error(`\n❌ Sync failed: ${error.message}`);
            process.exit(1);
        });
}

module.exports = SyncOrchestrator;
