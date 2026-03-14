
const { config } = require('../src/config');
const SupplierB = require('../src/suppliers/supplier-b');

async function probe() {
    const turum = new SupplierB(config.suppliers.supplier_b);
    console.log('Logging in...');
    await turum.login();
    console.log('Logged in.');

    // Prendi un prodotto dalla lista per avere un variant_id valido
    console.log('Fetching 1 product to get variant_id...');
    const products = await turum.fetchProducts({ limit: 1 });
    if (products.length === 0) {
        console.error('No products found');
        return;
    }
    const product = products[0];
    const variant = product.variants[0];


    // CHECK ACCOUNT
    try {
        console.log('Checking account info...');
        const me = await turum.authRequest('get', '/v1/account/me');
        console.log('Account info OK:', me.username);
    } catch (e) {
        console.error('Account check failed:', e.message);
        return;
    }


    // TRY GET PRODUCT DETAILS
    try {
        console.log(`Probing GET /v1/products/${product.sku}...`);
        const p1 = await turum.authRequest('get', `/v1/products/${product.sku}`);
        console.log('GET product by SKU success:', JSON.stringify(p1, null, 2));
    } catch (e) {
        console.log(`GET /v1/products/${product.sku} failed: ${e.response?.status}`);
    }

    try {
        // Try check_stock (singular)
        console.log(`Probing POST /v1/products/check_stock...`);
        const response = await turum.authRequest('post', '/v1/products/check_stock', {
            data: { variant_id: variant.supplierVariantId }
        });
        console.log('Response check_stock:', JSON.stringify(response, null, 2));
    } catch (e) {
        console.log(`POST /v1/products/check_stock failed: ${e.response?.status}`);
    }

}

probe();
