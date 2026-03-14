/**
 * run-all.js — Test Runner
 * 
 * Esegue tutti i file test-*.js nella cartella tests/ (esclusi quelli live/integrazione).
 * 
 * Uso: node tests/run-all.js
 *      npm test
 */

const { execSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const testsDir = __dirname;

// File da escludere (richiedono connessione live)
const EXCLUDE = [
    'test-shopify-api.js',     // richiede SHOPIFY_ACCESS_TOKEN
    'test-story-1.1.js',       // test live integrazione JKN+Shopify
    'test-supplier-b.js',  // richiede connessione live a Turum
    'run-all.js',              // questo file
];

function main() {
    console.log('🧪 Test Runner — Shopify Inventory Sync');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

    const testFiles = fs.readdirSync(testsDir)
        .filter(f => f.startsWith('test-') && f.endsWith('.js'))
        .filter(f => !EXCLUDE.includes(f))
        .sort();

    console.log(`📂 Trovati ${testFiles.length} file di test:\n`);
    testFiles.forEach(f => console.log(`   • ${f}`));
    console.log('');

    let passedFiles = 0;
    let failedFiles = 0;
    const fileResults = [];

    for (const file of testFiles) {
        const filePath = path.join(testsDir, file);
        const startTime = Date.now();

        try {
            execSync(`node "${filePath}"`, {
                cwd: path.resolve(testsDir, '..'),
                stdio: 'pipe',
                timeout: 30000, // 30s timeout per file
                env: { ...process.env, FORCE_COLOR: '0' },
            });

            const duration = Date.now() - startTime;
            passedFiles++;
            fileResults.push({ file, status: '✅', duration });
            console.log(`✅ ${file} (${duration}ms)`);
        } catch (error) {
            const duration = Date.now() - startTime;
            failedFiles++;
            fileResults.push({ file, status: '❌', duration });
            console.log(`❌ ${file} (${duration}ms)`);

            // Mostra le ultime righe di output per debugging
            const output = (error.stdout || '').toString().trim();
            const stderr = (error.stderr || '').toString().trim();
            if (output) {
                const lines = output.split('\n').slice(-5);
                lines.forEach(l => console.log(`   ${l}`));
            }
            if (stderr) {
                const lines = stderr.split('\n').slice(-3);
                lines.forEach(l => console.log(`   ⚠️ ${l}`));
            }
        }
    }

    // Summary
    console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log(`📊 File: ${passedFiles} passati | ${failedFiles} falliti | ${testFiles.length} totali`);
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

    if (failedFiles > 0) {
        console.log('❌ ALCUNI FILE FALLITI:');
        fileResults.filter(r => r.status === '❌').forEach(r => console.log(`   ${r.file}`));
        process.exit(1);
    } else {
        console.log('✅ TUTTI I FILE PASSATI!');
        process.exit(0);
    }
}

main();
