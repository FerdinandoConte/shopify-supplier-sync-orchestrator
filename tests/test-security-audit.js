/**
 * Test Suite — Phase 7 Audit: Security Checks
 * 
 * Verifica automatizzata:
 *   1. Nessun token/password hardcodato nei sorgenti
 *   2. .env in .gitignore
 *   3. GitHub workflows usano solo ${{ secrets.* }}
 *   4. No console.log che leakano variabili sensibili
 * 
 * Esegui: node tests/test-security-audit.js
 */

const fs = require('fs');
const path = require('path');

// ─── Test Framework Minimale ────────────────────────────────

let passed = 0;
let failed = 0;
const results = [];

function assert(condition, testName) {
    if (condition) {
        passed++;
        results.push({ status: '✅', name: testName });
        console.log(`  ✅ ${testName}`);
    } else {
        failed++;
        results.push({ status: '❌', name: testName });
        console.log(`  ❌ ${testName}`);
    }
}

// ─── Helpers ────────────────────────────────────────────────

const PROJECT_ROOT = path.resolve(__dirname, '..');

function getSourceFiles(dir, exts = ['.js']) {
    const files = [];
    const entries = fs.readdirSync(dir, { withFileTypes: true });

    for (const entry of entries) {
        const fullPath = path.join(dir, entry.name);
        if (entry.isDirectory() && entry.name !== 'node_modules' && entry.name !== '.git') {
            files.push(...getSourceFiles(fullPath, exts));
        } else if (entry.isFile() && exts.some(ext => entry.name.endsWith(ext))) {
            files.push(fullPath);
        }
    }

    return files;
}

// ─── TESTS ──────────────────────────────────────────────────

function main() {
    console.log('🧪 Test Suite — Phase 7: Security Audit');
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

    // S1: .env in .gitignore
    console.log('📋 S1: .env in .gitignore');
    {
        const gitignorePath = path.join(PROJECT_ROOT, '.gitignore');
        const hasGitignore = fs.existsSync(gitignorePath);
        assert(hasGitignore, '.gitignore file exists');

        if (hasGitignore) {
            const content = fs.readFileSync(gitignorePath, 'utf-8');
            assert(content.includes('.env'), '.gitignore contains .env');
        }
    }

    // S2: No hardcoded tokens/passwords in source files
    console.log('\n📋 S2: No hardcoded secrets in source files');
    {
        const srcFiles = getSourceFiles(path.join(PROJECT_ROOT, 'src'));

        // Patterns that indicate hardcoded secrets
        const secretPatterns = [
            // Real tokens/keys (long alphanumeric strings assigned to variables)
            /(?:token|password|secret|api_key)\s*[:=]\s*['"][A-Za-z0-9_-]{20,}['"]/i,
            // Shopify tokens (shpat_ prefix)
            /shpat_[a-f0-9]{32}/i,
            /\d{8,}:[A-Za-z0-9_-]{30,}/,
        ];

        let foundSecrets = 0;

        for (const file of srcFiles) {
            const content = fs.readFileSync(file, 'utf-8');
            const relPath = path.relative(PROJECT_ROOT, file);

            for (const pattern of secretPatterns) {
                const match = content.match(pattern);
                if (match) {
                    console.log(`  ⚠️  Possible secret in ${relPath}: ${match[0].substring(0, 30)}...`);
                    foundSecrets++;
                }
            }
        }

        assert(foundSecrets === 0, `No hardcoded secrets found (scanned ${srcFiles.length} files)`);
    }

    // S3: Source files use config/env vars for sensitive data
    console.log('\n📋 S3: Config module used for credentials');
    {
        const configPath = path.join(PROJECT_ROOT, 'src', 'config.js');
        const hasConfig = fs.existsSync(configPath);
        assert(hasConfig, 'config.js exists');

        if (hasConfig) {
            const content = fs.readFileSync(configPath, 'utf-8');
            assert(content.includes('process.env'), 'config.js reads from process.env');
            assert(content.includes('dotenv') || content.includes("require('dotenv')"), 'config.js loads dotenv');
        }
    }

    // S4: GitHub workflows use only secrets, no hardcoded values
    console.log('\n📋 S4: GitHub workflows use secrets only');
    {
        const workflowsDir = path.join(PROJECT_ROOT, '.github', 'workflows');
        const hasWorkflows = fs.existsSync(workflowsDir);

        if (hasWorkflows) {
            const workflowFiles = fs.readdirSync(workflowsDir)
                .filter(f => f.endsWith('.yml') || f.endsWith('.yaml'));

            let foundHardcodedEnv = 0;

            for (const file of workflowFiles) {
                const content = fs.readFileSync(path.join(workflowsDir, file), 'utf-8');

                // Check for env vars that have hardcoded values instead of secrets
                const lines = content.split('\n');
                for (let i = 0; i < lines.length; i++) {
                    const line = lines[i];
                    // Match env assignments like SHOPIFY_ACCESS_TOKEN: "actual_value"
                    // but not like SHOPIFY_ACCESS_TOKEN: ${{ secrets.SHOPIFY_ACCESS_TOKEN }}
                    if (/^\s*(SHOPIFY_|SUPPLIER_A_|SUPPLIER_B_)/.test(line) &&
                        !line.includes('${{') && !line.includes('secrets.')) {
                        console.log(`  ⚠️  ${file}:${i + 1}: ${line.trim()}`);
                        foundHardcodedEnv++;
                    }
                }
            }

            assert(foundHardcodedEnv === 0, `No hardcoded env values in ${workflowFiles.length} workflow files`);
        } else {
            console.log('  ⏭️  No .github/workflows directory found — skipped');
        }
    }

    // S5: No console.log leaking sensitive env vars
    console.log('\n📋 S5: No console.log leaking env vars');
    {
        const srcFiles = getSourceFiles(path.join(PROJECT_ROOT, 'src'));
        const dangerousPatterns = [
            /console\.log.*process\.env\.(SHOPIFY_ACCESS_TOKEN|SUPPLIER_A_API_KEY|SUPPLIER_B_PASSWORD)/i,
            /console\.log.*config\.(shopify\.accessToken|suppliers\.supplier_a\.apiKey|suppliers\.supplier_b\.password)/,
        ];

        let leaks = 0;

        for (const file of srcFiles) {
            const content = fs.readFileSync(file, 'utf-8');
            const relPath = path.relative(PROJECT_ROOT, file);

            for (const pattern of dangerousPatterns) {
                if (pattern.test(content)) {
                    console.log(`  ⚠️  Possible env leak in ${relPath}`);
                    leaks++;
                }
            }
        }

        assert(leaks === 0, `No console.log leaking sensitive env vars (${srcFiles.length} files)`);
    }

    // S6: No TODO comments remaining in source files
    console.log('\n📋 S6: No TODO comments remaining');
    {
        const srcFiles = getSourceFiles(path.join(PROJECT_ROOT, 'src'));
        let todos = 0;

        for (const file of srcFiles) {
            const content = fs.readFileSync(file, 'utf-8');
            const relPath = path.relative(PROJECT_ROOT, file);
            const matches = content.match(/\/\/\s*TODO/gi);

            if (matches) {
                console.log(`  ⚠️  ${matches.length} TODO(s) in ${relPath}`);
                todos += matches.length;
            }
        }

        assert(todos === 0, `No TODO comments in source files (${srcFiles.length} files scanned)`);
    }

    // Summary
    console.log('\n━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━');
    console.log(`📊 Risultati: ${passed} passati | ${failed} falliti`);
    console.log('━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━\n');

    if (failed > 0) {
        console.log('❌ ALCUNI TEST FALLITI');
        results.filter(r => r.status === '❌').forEach(r => console.log(`   ${r.name}`));
        process.exit(1);
    } else {
        console.log('✅ TUTTI I TEST PASSATI!');
        process.exit(0);
    }
}

main();
