import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { guardedRace } from './mysql-lock.mjs'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const base = 'http://127.0.0.1:5173'
const api = 'http://127.0.0.1:8000'
const worker = 'http://127.0.0.1:8001'
const tag = randomUUID().replaceAll('-', '')
const slug = 'cart-e2e-' + tag
const cwd = path.join(root, 'backend')
const fixture = fileURLToPath(new URL('./cart-fixtures.php', import.meta.url))
const output = path.join(root, 'cart-validation', 'admin-' + new Date().toISOString().replaceAll(':', '-'))
const results = []
const errors = []
let browser

function fixtures(mode) {
  return JSON.parse(execFileSync('php', [fixture, mode, tag], { cwd, encoding: 'utf8' }))
}

function ok(message) {
  results.push(message)
  console.log(message)
}

async function request(token, method, url, body, expected = 200, server = api) {
  const response = await fetch(server + '/api' + url, {
    method, signal: AbortSignal.timeout(12000),
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (expected !== null) assert.equal(response.status, expected, method + ' ' + url)
  const content = response.status === 204 ? null : await response.json()
  return { status: response.status, data: content?.data }
}

async function save(page, route) {
  const response = page.waitForResponse((res) => res.url().endsWith('/api/admin' + route) && ['POST', 'PATCH'].includes(res.request().method()))
  await page.getByRole('button', { name: 'Enregistrer', exact: true }).click()
  const result = await response
  assert.ok([200, 201].includes(result.status()), 'Enregistrement ' + route + ' : ' + result.status())
  await page.getByText('Fiche enregistrée.').waitFor()
  return (await result.json()).data
}

async function filter(page, text) {
  const loaded = page.waitForResponse((response) => {
    const url = new URL(response.url())
    return url.pathname.startsWith('/api/admin/') && url.searchParams.get('search') === text
  })
  await page.getByRole('searchbox', { name: 'Rechercher' }).fill(text)
  await page.getByRole('button', { name: 'Lancer la recherche' }).click()
  const response = await loaded
  assert.equal(response.status(), 200, 'Recherche « ' + text + ' »')
  return (await response.json()).data
}

async function capture(page, label, name, heading) {
  await page.getByRole('heading', { name: heading, exact: true }).waitFor()
  await page.locator('.admin-panel').first().waitFor()
  assert.ok(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), name + ' déborde')
  await page.screenshot({ path: path.join(output, label + '-' + name + '.png'), fullPage: true, animations: 'disabled' })
}

mkdirSync(output, { recursive: true })
try {
  const data = fixtures('admin-setup')
  assert.equal(data.driver, 'mysql')
  await request(null, 'GET', '/health', undefined, 200, worker)
  const [adminEmail, customerEmail] = data.emails
  const [{ data: customerSession }] = await Promise.all([
    request(null, 'POST', '/login', { email: customerEmail, password: data.password }),
    request(null, 'GET', '/admin/dashboard', undefined, 401),
  ])
  const customer = customerSession.token
  await request(customer, 'GET', '/admin/dashboard', undefined, 403)
  await request(customer, 'PATCH', '/admin/orders/987654/status', { status: 'delivered', role: 'admin' }, 403)

  browser = await chromium.launch({ channel: 'msedge', headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  page.setDefaultTimeout(18000)
  page.on('pageerror', (error) => errors.push(String(error)))
  page.on('response', (response) => { if (response.status() >= 400) errors.push(response.status() + ' ' + response.url()) })
  await page.goto(base + '/admin')
  await page.getByRole('heading', { name: 'Se connecter', exact: true }).waitFor()
  await page.getByLabel('Adresse e-mail').fill(adminEmail)
  await page.getByLabel('Mot de passe', { exact: true }).fill(data.password)
  const signedIn = page.waitForResponse((response) => response.url().endsWith('/api/login'))
  await page.getByRole('button', { name: 'Me connecter' }).click()
  const admin = (await (await signedIn).json()).data.token
  await page.getByRole('heading', { name: 'Vue d’ensemble', exact: true }).waitFor()
  const other = await browser.newPage()
  await other.addInitScript((token) => globalThis.sessionStorage.setItem('shopflow.session', token), customer)
  await other.goto(base + '/admin/commandes')
  await other.getByRole('heading', { name: 'Accès administrateur refusé' }).waitFor()
  await other.close()
  const nav = page.getByRole('navigation', { name: 'Navigation administrative' })
  await page.getByRole('button', { name: 'Rétracter la barre latérale' }).click()
  await page.getByRole('button', { name: 'Développer la barre latérale' }).click()
  ok('Accès · visiteur redirigé, client refusé, accès administrateur vérifié sur l’API et dans Edge')

  await nav.getByRole('link', { name: 'Catégories', exact: true }).click()
  await page.getByRole('button', { name: 'Ajouter une catégorie' }).click()
  await page.getByLabel('Nom', { exact: true }).fill('Catégorie administrative temporaire')
  await page.getByLabel('Identifiant URL').fill(slug + '-admin-category')
  const category = await save(page, '/categories')
  await filter(page, 'Catégorie administrative temporaire')
  const categoryRow = page.getByRole('row').filter({ hasText: 'Catégorie administrative temporaire' })
  await categoryRow.getByRole('button', { name: 'Modifier' }).click()
  await page.getByLabel('Nom', { exact: true }).fill('Catégorie administrative révisée')
  await save(page, '/categories/' + category.id)

  await nav.getByRole('link', { name: 'Produits', exact: true }).click()
  await page.getByRole('button', { name: 'Ajouter un produit' }).click()
  const editor = page.getByRole('form', { name: 'Fiche produit' })
  await editor.getByLabel('Nom', { exact: true }).fill('Produit administratif temporaire')
  await editor.getByLabel('Identifiant URL').fill(slug + '-admin-product')
  await editor.getByLabel('Catégorie', { exact: true }).selectOption(String(category.id))
  await editor.getByLabel('Prix en MAD').fill('129.95')
  await editor.getByLabel('Quantité en stock').fill('7')
  await editor.getByLabel('Description').fill('Description du produit de test.')
  await editor.getByLabel('Image du produit').setInputFiles({
    name: 'agriculture.png', mimeType: 'image/png',
    buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=', 'base64'),
  })
  const product = await save(page, '/products')
  const imageResponse = await fetch(api + product.image)
  assert.equal(imageResponse.status, 200)
  await imageResponse.arrayBuffer()
  const productRow = page.getByRole('row').filter({ hasText: 'Produit administratif temporaire' })
  await productRow.locator('img').evaluate((image) => image.decode())
  const filteredProducts = await filter(page, 'Produit administratif temporaire')
  assert.ok(filteredProducts.data.some(({ id }) => id === product.id), 'Le produit créé figure dans les résultats')
  await productRow.getByRole('button', { name: 'Modifier' }).click()
  await editor.getByLabel('Quantité en stock').fill('4')
  await save(page, '/products/' + product.id)
  await page.getByLabel('Stock', { exact: true }).selectOption('low')
  await productRow.waitFor()
  await request(admin, 'DELETE', '/admin/categories/' + category.id, undefined, 409)
  await request(admin, 'PATCH', '/admin/products/' + product.id, { stock: 20, expected_stock: 7 }, 409)
  ok('Catalogue · création et édition de catégorie, image réelle, filtres et modification de stock avec rejet des valeurs obsolètes')

  const { data: address } = await request(customer, 'POST', '/addresses', {
    recipient: 'Client temporaire', phone: '+212612345678', line1: '10 rue des Champs', city: 'Rabat', postal_code: '01000',
  }, 201)
  async function order(productId, quantity = 1) {
    await request(customer, 'POST', '/cart/items', { product_id: productId, quantity })
    return (await request(customer, 'POST', '/orders', { address_id: address.id, idempotency_key: randomUUID() }, 201)).data
  }
  const raceProduct = data.productIds[0]
  const raced = await order(raceProduct, 2)
  const statuses = await guardedRace(() => [
    request(admin, 'PATCH', '/admin/orders/' + raced.id + '/status', { status: 'cancelled' }, null),
    request(customer, 'PATCH', '/orders/' + raced.id + '/cancel', undefined, null, worker),
  ], { fixture, tag, cwd })
  assert.deepEqual(statuses.map(({ status }) => status).sort(), [200, 409])
  assert.equal((await request(null, 'GET', '/products/' + raceProduct)).data.stock, 12)
  const purchase = await order(product.id, 2)
  await request(admin, 'PATCH', '/admin/orders/' + purchase.id + '/status', { status: 'delivered' }, 409)
  await nav.getByRole('link', { name: 'Commandes', exact: true }).click()
  await filter(page, purchase.reference)
  await page.getByLabel('Statut', { exact: true }).selectOption('pending')
  await page.getByRole('link', { name: purchase.reference }).click()
  await page.getByRole('button', { name: 'Confirmer', exact: true }).click()
  await page.getByText('Confirmée', { exact: true }).waitFor()
  assert.equal((await request(null, 'GET', '/products/' + product.id)).data.stock, 2)
  await page.getByRole('button', { name: 'Marquer comme expédiée' }).click()
  await page.getByText('Expédiée', { exact: true }).waitFor()
  await page.getByRole('button', { name: 'Marquer comme livrée' }).click()
  await page.getByText('Livrée', { exact: true }).waitFor()
  const cancellable = await order(product.id)
  await page.goto(base + '/admin/commandes/' + cancellable.id)
  await page.getByRole('button', { name: 'Annuler la commande' }).click()
  await page.getByRole('button', { name: 'Confirmer l’annulation' }).click()
  await page.getByText('Annulée', { exact: true }).waitFor()
  assert.equal((await request(null, 'GET', '/products/' + product.id)).data.stock, 2)
  ok('Commandes · transitions, concurrence admin/client sur deux processus MySQL et restauration unique du stock')

  await nav.getByRole('link', { name: 'Clients', exact: true }).click()
  await filter(page, customerEmail)
  const client = page.getByRole('row').filter({ hasText: customerEmail })
  await client.getByRole('link').click()
  await page.getByRole('heading', { name: 'Historique des commandes' }).waitFor()
  const snapshot = (await request(admin, 'GET', '/admin/customers/' + customerSession.user.id)).data
  assert.equal(snapshot.customer.delivered_count, 1)
  assert.equal(snapshot.revenue, '259.90')
  assert.equal(snapshot.orders.total, 3)
  for (const key of ['password', 'remember_token', 'token']) assert.ok(!(key in snapshot.customer))
  const dashboard = (await request(admin, 'GET', '/admin/dashboard')).data
  assert.equal(dashboard.sales.length, 14)
  assert.ok(dashboard.top_products.some(({ id, quantity }) => id === product.id && Number(quantity) === 2))
  ok('Pilotage · ventes livrées, classement et historique client alimentés par MySQL')

  const sizes = [['desktop', { width: 1440, height: 900 }], ['tablette', { width: 768, height: 1024 }], ['mobile', { width: 375, height: 812 }]]
  for (const [label, viewport] of sizes) {
    await page.setViewportSize(viewport)
    for (const [name, url, heading] of [
      ['dashboard', '/admin', 'Vue d’ensemble'], ['produits', '/admin/produits?search=' + product.slug, 'Produits'],
      ['categories', '/admin/categories', 'Catégories'], ['commandes', '/admin/commandes', 'Commandes'],
      ['commande', '/admin/commandes/' + purchase.id, 'Détail de la commande'], ['clients', '/admin/clients', 'Clients'],
    ]) {
      await page.goto(base + url)
      await capture(page, label, name, heading)
    }
    if (label !== 'desktop') {
      const menu = page.getByRole('button', { name: 'Menu administratif' })
      await menu.click()
      await nav.getByRole('link', { name: 'Produits', exact: true }).click()
      await page.getByRole('heading', { name: 'Produits', exact: true }).waitFor()
      assert.equal(await menu.getAttribute('aria-expanded'), 'false')
    }
  }
  await page.goto(base + '/admin/produits?search=' + product.slug)
  await productRow.getByRole('button', { name: 'Supprimer' }).click()
  await page.getByRole('button', { name: 'Confirmer la suppression' }).click()
  await page.getByText('Produit retiré du catalogue.').waitFor()
  await request(null, 'GET', '/products/' + product.id, undefined, 404)
  assert.equal((await request(admin, 'GET', '/admin/orders/' + purchase.id)).data.items[0].product_name, 'Produit administratif temporaire')
  const emptyCategory = (await request(admin, 'POST', '/admin/categories', {
    name: 'Catégorie administrative vide', slug: slug + '-admin-empty',
  }, 201)).data
  await page.goto(base + '/admin/categories')
  await filter(page, 'Catégorie administrative vide')
  await page.getByRole('row').filter({ hasText: 'Catégorie administrative vide' }).getByRole('button', { name: 'Supprimer' }).click()
  await page.getByRole('button', { name: 'Confirmer la suppression' }).click()
  await page.getByText('Catégorie supprimée.').waitFor()
  await request(admin, 'PATCH', '/admin/categories/' + emptyCategory.id, { name: 'Supprimée' }, 404)
  assert.deepEqual(errors, [])
  ok('Responsive · 18 captures sur 3 tailles, navigation rétractable et suppressions confirmées')
} catch (error) {
  process.exitCode = 1
  errors.push(String(error))
  console.error(error)
  if (browser) await browser.contexts().flatMap((context) => context.pages())[0]?.screenshot({ path: path.join(output, 'diagnostic.png') }).catch(() => {})
} finally {
  await browser?.close()
  try {
    assert.equal(fixtures('cleanup').remaining, 0)
    ok('Nettoyage · données et images temporaires supprimées')
  } catch (error) {
    process.exitCode = 1
    errors.push(String(error))
    console.error(error)
  }
  writeFileSync(path.join(output, 'rapport-admin.json'), JSON.stringify({ results, errors }, null, 2))
  console.log('Rapport et captures : ' + output)
}
