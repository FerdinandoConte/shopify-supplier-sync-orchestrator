/**
 * SizeConverter — Tabella conversione taglie US/UK → EU.
 * 
 * Tabella editabile per convertire taglie da diversi sistemi
 * al formato EU standard usato su Shopify.
 * 
 * Supporta: Men, Women, GS (Grade School / Kids)
 * 
 * Uso:
 *   const converter = new SizeConverter();
 *   converter.toEU('9', 'MEN', 'US')  → '42.5'
 *   converter.toEU('7', 'WOMEN', 'US') → '38'
 *   converter.normalize('42.5')         → '42.5'  (già EU)
 *   converter.normalize('42 1/3')       → '42.5'  (Adidas fraction → decimal)
 */

class SizeConverter {
    constructor() {
        // === TABELLE CONVERSIONE EDITABILI ===
        // Formato: { US: EU }
        // Fonte: tabelle standard Nike/Adidas/NB

        this.tables = {
            // Men's US → EU
            MEN_US: {
                '3.5': '35.5', '4': '36', '4.5': '36.5', '5': '37.5',
                '5.5': '38', '6': '38.5', '6.5': '39', '7': '40',
                '7.5': '40.5', '8': '41', '8.5': '42', '9': '42.5',
                '9.5': '43', '10': '44', '10.5': '44.5', '11': '45',
                '11.5': '45.5', '12': '46', '12.5': '46.5', '13': '47.5',
                '14': '48.5', '15': '49.5', '16': '50.5',
            },

            // Women's US → EU
            WOMEN_US: {
                '4': '34', '4.5': '34.5', '5': '35', '5.5': '35.5',
                '6': '36', '6.5': '36.5', '7': '37.5', '7.5': '38',
                '8': '38.5', '8.5': '39', '9': '40', '9.5': '40.5',
                '10': '41', '10.5': '42', '11': '42.5', '11.5': '43',
                '12': '44',
            },

            // GS (Grade School) US → EU
            GS_US: {
                '3.5': '35.5', '4': '36', '4.5': '36.5', '5': '37.5',
                '5.5': '38', '6': '38.5', '6.5': '39', '7': '40',
            },

            // Men's UK → EU
            MEN_UK: {
                '3': '35.5', '3.5': '36', '4': '36.5', '4.5': '37.5',
                '5': '38', '5.5': '38.5', '6': '39', '6.5': '40',
                '7': '40.5', '7.5': '41', '8': '42', '8.5': '42.5',
                '9': '43', '9.5': '44', '10': '44.5', '10.5': '45',
                '11': '45.5', '11.5': '46', '12': '47.5', '13': '48.5',
            },
        };

        // === ADIDAS FRACTION → DECIMAL ===
        // Adidas usa "42 1/3" invece di "42.5"
        this.adidasFractionMap = {
            '1/3': '.5',    // 42 1/3 → 42.5 (approssimazione)
            '2/3': '.5',    // 36 2/3 → 36.5 (approssimazione)
        };
    }

    /**
     * Converte una taglia US/UK in EU.
     * @param {string} size - Taglia originale (es: '9', '42')
     * @param {string} gender - 'MEN' | 'WOMEN' | 'UNISEX' | 'GS'
     * @param {string} system - 'US' | 'UK' | 'EU'
     * @returns {string|null} Taglia EU o null se non trovata
     */
    toEU(size, gender = 'MEN', system = 'US') {
        if (!size) return null;
        const sizeStr = String(size).trim();

        // Già EU
        if (system === 'EU') return this.normalize(sizeStr);

        // Determina la tabella da usare
        let tableKey;
        if (gender === 'WOMEN') {
            tableKey = `WOMEN_${system}`;
        } else if (gender === 'GS') {
            tableKey = `GS_${system}`;
        } else {
            tableKey = `MEN_${system}`;
        }

        const table = this.tables[tableKey];
        if (!table) return null;

        return table[sizeStr] || null;
    }

    /**
     * Normalizza una taglia EU (gestisce frazioni Adidas, spazi, etc.).
     * @param {string} sizeEU - Taglia EU (es: '42', '42 1/3', '36 2/3')
     * @returns {string} Taglia normalizzata (es: '42', '42.5', '36.5')
     */
    normalize(sizeEU) {
        if (!sizeEU) return null;
        let s = String(sizeEU).trim();

        // Converti frazioni Adidas: "42 1/3" → "42.5"
        for (const [fraction, decimal] of Object.entries(this.adidasFractionMap)) {
            if (s.includes(fraction)) {
                s = s.replace(fraction, '').trim() + decimal;
                break;
            }
        }

        return s;
    }

    /**
     * Normalizza tutte le taglie EU nelle varianti di un prodotto.
     * Modifica le varianti in-place e ritorna il prodotto.
     * @param {object} product - Prodotto normalizzato (formato standard)
     * @returns {object} Prodotto con sizeEU normalizzate
     */
    normalizeProductSizes(product) {
        if (product.variants) {
            for (const variant of product.variants) {
                if (variant.sizeEU) {
                    variant.sizeEU = this.normalize(variant.sizeEU);
                }
            }
        }
        return product;
    }

    /**
     * Ritorna tutte le tabelle (per debug/export).
     * @returns {object}
     */
    getTables() {
        return { ...this.tables };
    }

    /**
     * Aggiorna una singola entry nella tabella.
     * @param {string} tableKey - Es: 'MEN_US', 'WOMEN_US'
     * @param {string} fromSize - Taglia sorgente
     * @param {string} toEU - Taglia EU di destinazione
     */
    updateEntry(tableKey, fromSize, toEU) {
        if (!this.tables[tableKey]) {
            throw new Error(`Tabella ${tableKey} non trovata. Tabelle: ${Object.keys(this.tables).join(', ')}`);
        }
        this.tables[tableKey][String(fromSize)] = String(toEU);
    }
}

module.exports = SizeConverter;
