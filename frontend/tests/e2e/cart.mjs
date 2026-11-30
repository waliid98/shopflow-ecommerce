import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const base = 'http://127.0.0.1:5173'
const timestamp = new Date().toISOString().replaceAll(':', '-')
const output = path.join(root, 'cart-validation', timestamp)
const tag = randomUUID().replaceAll('-', '')
const fixtureFile = fileURLToPath(new URL('./cart-fixtures.php', import.meta.url))
const fixtures = (mode) => JSON.parse(execFileSync('php', [fixtureFile, mode, tag], {
  cwd: path.join(root, 'backend'), encoding: 'utf8',
}))
const money = new Intl.NumberFormat('fr-MA', { style: 'currency', currency: 'MAD' })
const results = []
const network = []
const consoleProblems = []
const assetFailures = []
const ids = Array.from({ length: 16 }, (_, i) => 'F' + String(i + 1).padStart(2, '0'))
const viewports = [
  ['desktop', { width: 1440, height: 900 }],
  ['tablette', { width: 768, height: 1024 }],
  ['mobile', { width: 375, height: 812 }],
]
let browser
let current = 'ENV'
let failed = false

function ok(id, observed) {
  results.push({ id, status: 'réussi', observed })
  console.log(id, observed)
}

function track(page) {
  page.on('pageerror', (error) => consoleProblems.push(String(error)))
  page.on('console', (msg) => {
    if (['warning', 'error'].includes(msg.type())) consoleProblems.push({
      type: msg.type(), text: msg.text(), url: msg.location().url,
    })
  })
  page.on('response', (res) => {
    const url = new URL(res.url())
    if (url.pathname.startsWith('/api/')) network.push({
      scope: current, method: res.request().method(), path: url.pathname,
      status: res.status(),
    })
    else if (res.status() >= 400) assetFailures.push({ url: res.url(), status: res.status() })
  })
  page.on('requestfailed', (req) => {
    if (req.failure()?.errorText !== 'net::ERR_ABORTED') {
      assetFailures.push({ url: req.url(), error: req.failure()?.errorText })
    }
  })
}

async function response(page, method, pathname, action, status = 200) {
  const [res] = await Promise.all([
    page.waitForResponse((res) => new URL(res.url()).pathname === pathname && res.request().method() === method),
    action(),
  ])
  assert.equal(res.status(), status, method + ' ' + pathname)
  return (await res.json()).data
}

async function at(page, name) {
  await page.getByRole('heading', { name, exact: true }).first().waitFor()
}

async function login(page, email, password) {
  await page.goto(base + '/connexion')
  await page.getByLabel('Adresse e-mail').fill(email)
  await page.getByLabel('Mot de passe', { exact: true }).fill(password)
  const account = await response(page, 'POST', '/api/login',
    () => page.getByRole('button', { name: 'Me connecter' }).click())
  assert.equal(account.user.email, email)
  assert.equal(account.user.role, 'client')
  await at(page, 'Mon profil')
}

function cartLink(page, quantity) {
  return page.getByRole('link', { name: 'Panier, ' + quantity + ' article' + (quantity === 1 ? '' : 's'), exact: true })
}

async function add(page, status = 200) {
  return response(page, 'POST', '/api/cart/items',
    () => page.getByRole('button', { name: 'Ajouter au panier' }).click(), status)
}

function row(page, product) {
  return page.locator('.cart-line').filter({ has: page.getByRole('heading', { name: product.name, exact: true }) })
}

async function setQty(page, product, lineId, qty) {
  const line = row(page, product)
  await line.getByRole('spinbutton').fill(String(qty))
  const data = await response(page, 'PATCH', '/api/cart/items/' + lineId,
    () => line.getByRole('button', { name: 'Mettre à jour' }).click())
  assert.equal(await line.getByRole('spinbutton').inputValue(), String(qty))
  return data
}

async function layout(page, mode) {
  const metrics = await page.evaluate(() => ({
    viewport: globalThis.innerWidth,
    scrollWidth: globalThis.document.documentElement.scrollWidth,
  }))
  assert.ok(metrics.scrollWidth <= metrics.viewport, mode + ' horizontal overflow: ' + JSON.stringify(metrics))
  const controls = {
    accueil: ['.hero .button', '.category-card'],
    connexion: ['.account-form input', '.account-form button', '.account-switch a'],
    inscription: ['.account-form input', '.account-form button', '.account-switch a'],
    profil: ['.profile-card button'],
    catalogue: ['.nav-actions .cart-button', '.nav-search button', '.catalog-controls select', '.product-link'],
    produit: ['.nav-actions .cart-button', '.add-to-cart button'],
    panier: ['.nav-actions .cart-button', '.cart-quantity input', '.cart-quantity button', '.cart-line > button', '.cart-summary button'],
  }
  for (const selector of controls[mode]) {
    const control = page.locator(selector).first()
    await control.scrollIntoViewIfNeeded()
    assert.equal(await control.isVisible(), true, selector)
    assert.equal(await control.isEnabled(), true, selector)
    const target = await control.evaluate((el) => {
      const { x, y, width, height } = el.getBoundingClientRect()
      const hit = globalThis.document.elementFromPoint(x + width / 2, y + height / 2)
      return { x, right: x + width, viewport: globalThis.innerWidth, hittable: el.contains(hit) }
    })
    assert.ok(target.x >= -1 && target.right <= target.viewport + 1 && target.hittable, selector + ' ' + JSON.stringify(target))
  }
  await page.evaluate(() => globalThis.scrollTo(0, 0))
  await page.locator('img').evaluateAll((images) => Promise.race([
    Promise.all(images.map((img) => img.decode().catch(() => {}))),
    new Promise((resolve) => setTimeout(resolve, 1200)),
  ]))
}

mkdirSync(output, { recursive: true })
try {
  current = 'ENV'
  const data = fixtures('setup')
  assert.equal(data.driver, 'mysql')
  const channel = process.env.SHOPFLOW_BROWSER || 'msedge'
  browser = await chromium.launch({ channel, headless: true })
  const context = await browser.newContext({ viewport: viewports[0][1] })
  const page = await context.newPage()
  track(page)
  const [email1, email2] = data.emails
  const password = data.password
  ok('ENV', 'MySQL, proxy Vite, ' + channel + ' ' + browser.version())

  current = 'UI'
  await page.goto(base)
  await at(page, 'L’agriculture de demain, aujourd’hui.')
  await page.keyboard.press('Tab')
  assert.equal(await page.locator('.skip-link').evaluate((link) => link === link.ownerDocument.activeElement), true)
  await page.keyboard.press('Enter')
  assert.equal(await page.locator('main').evaluate((main) => main === main.ownerDocument.activeElement), true)
  const tile = page.getByRole('link', { name: /Semences et plants/ })
  await tile.waitFor()
  assert.equal(await page.locator('.category-card').count(), 6)
  await tile.click()
  await at(page, 'Catalogue')
  await at(page, 'Semences de tomate')
  assert.equal(await page.getByLabel('Catégorie').locator('option:checked').innerText(), 'Semences et plants')
  await page.getByRole('search', { name: 'Rechercher un produit' }).getByRole('searchbox').fill('agrinova-sans-resultat')
  await page.getByRole('search', { name: 'Rechercher un produit' }).getByRole('button').click()
  await at(page, 'Aucun résultat sur cette page')
  ok(current, 'Accueil AgriNova, six univers, filtre catalogue et état vide vérifiés')

  current = 'F01'
  await login(page, email1, password)
  ok(current, 'Client A connecté et profil affiché')

  current = 'F02'
  const catalog = await response(page, 'GET', '/api/products',
    () => page.getByRole('navigation', { name: 'Navigation principale' }).getByRole('link', { name: 'Catalogue' }).click())
  await at(page, 'Catalogue')
  const [product, second] = data.productIds.map((id) => catalog.data.find((entry) => entry.id === id))
  assert.ok(product && second)
  await page.locator('.product-card').first().waitFor()
  ok(current, catalog.total + ' produits, catalogue alimenté par MySQL')

  current = 'F03'
  const url = '/api/products/' + product.id
  const details = await response(page, 'GET', url,
    () => page.locator('.product-link[href="/produits/' + product.id + '"]').click())
  await at(page, product.name)
  assert.equal(await page.getByRole('button', { name: 'Ajouter au panier' }).isEnabled(), true)
  ok(current, product.name + ', stock initial ' + details.stock)

  current = 'F04'
  const initial = await add(page)
  const lineId = initial.items[0].id
  assert.equal(initial.items[0].product.id, product.id)
  assert.equal(initial.item_count, 1)
  await page.getByRole('status').filter({ hasText: 'Produit ajouté au panier' }).waitFor()
  ok(current, 'Ligne créée avec une unité')

  current = 'F05'
  await cartLink(page, 1).waitFor()
  ok(current, 'Badge de la navbar à 1')

  current = 'F06'
  await cartLink(page, 1).click()
  await at(page, 'Mon panier')
  const cartImage = row(page, product).locator('.product-image img')
  await cartImage.waitFor()
  assert.ok(await cartImage.evaluate(async (img) => { await img.decode(); return img.naturalWidth > 0 }))
  assert.equal(await row(page, product).getByRole('spinbutton').inputValue(), '1')
  assert.ok((await row(page, product).innerText()).includes(money.format(product.price)))
  ok(current, 'Visuel, nom, prix unitaire et quantité affichés')

  current = 'F07'
  await setQty(page, product, lineId, 3)
  await cartLink(page, 3).waitFor()
  await setQty(page, product, lineId, 2)
  await cartLink(page, 2).waitFor()
  ok(current, 'Quantité et badge 1 → 3 → 2')

  current = 'F08'
  await page.goto(base + '/produits/' + second.id)
  await at(page, second.name)
  const twoLines = await add(page)
  const secondLine = twoLines.items.find((line) => line.product.id === second.id).id
  const expected = ((2 * Math.round(Number(product.price) * 100) + Math.round(Number(second.price) * 100)) / 100).toFixed(2)
  assert.equal(twoLines.total, expected)
  await cartLink(page, 3).click()
  for (const line of twoLines.items) {
    const subtotal = ((Math.round(Number(line.product.price) * 100) * line.quantity) / 100).toFixed(2)
    assert.equal(line.subtotal, subtotal)
    assert.equal(await row(page, line.product).locator('.cart-subtotal').innerText(), money.format(subtotal))
  }
  assert.equal(await page.locator('.cart-summary strong').innerText(), money.format(expected))
  ok(current, 'Sous-totaux vérifiés et total de ' + expected + ' MAD sur deux lignes')

  current = 'F09'
  await row(page, product).getByRole('link', { name: product.name }).click()
  await at(page, product.name)
  const merged = await add(page)
  assert.equal(merged.items.length, 2)
  assert.equal(merged.items.find((line) => line.id === lineId).quantity, 3)
  await cartLink(page, 4).waitFor()
  ok(current, 'Identifiant conservé, 3 unités sur la même ligne')

  current = 'F10'
  await cartLink(page, 4).click()
  const qty = row(page, product).getByRole('spinbutton')
  await qty.fill(String(details.stock + 1))
  assert.equal(await qty.evaluate((input) => input.validity.rangeOverflow), true)
  await row(page, product).getByRole('button', { name: 'Mettre à jour' }).click()
  assert.equal(await qty.evaluate((input) => input.matches(':invalid')), true)
  await setQty(page, product, lineId, details.stock)
  await row(page, product).getByRole('link', { name: product.name }).click()
  await at(page, product.name)
  await add(page, 422)
  await page.getByRole('alert').filter({ hasText: 'Stock insuffisant' }).waitFor()
  await cartLink(page, details.stock + 1).waitFor()
  ok(current, 'Limite du formulaire et réponse API 422, message visible, compteur stable')

  current = 'F11'
  await cartLink(page, details.stock + 1).click()
  const removed = await response(page, 'DELETE', '/api/cart/items/' + secondLine,
    () => row(page, second).getByRole('button', { name: 'Supprimer ' + second.name }).click())
  assert.equal(removed.items.length, 1)
  await row(page, second).waitFor({ state: 'detached' })
  await setQty(page, product, lineId, 2)
  ok(current, 'Seule la ligne retirée disparaît')

  current = 'F12'
  const persisted = await response(page, 'GET', '/api/cart', () => page.reload())
  assert.equal(persisted.items[0].id, lineId)
  await cartLink(page, 2).waitFor()
  assert.equal(await row(page, product).getByRole('spinbutton').inputValue(), '2')
  ok(current, 'Même ligne et quantité 2 après actualisation')

  current = 'F13'
  await page.getByRole('link', { name: 'Compte', exact: true }).click()
  await at(page, 'Mon profil')
  const [logout] = await Promise.all([
    page.waitForResponse((res) => res.url().endsWith('/api/logout')),
    page.getByRole('button', { name: 'Se déconnecter' }).click(),
  ])
  assert.equal(logout.status(), 204)
  await at(page, 'Se connecter')
  await login(page, email1, password)
  await cartLink(page, 2).click()
  await row(page, product).waitFor()
  assert.equal(await row(page, product).getByRole('spinbutton').inputValue(), '2')
  ok(current, 'Même article et quantité après reconnexion')

  current = 'F14'
  const otherContext = await browser.newContext({ viewport: viewports[0][1] })
  const other = await otherContext.newPage()
  track(other)
  await login(other, email2, password)
  await cartLink(other, 0).click()
  await at(other, 'Votre panier est vide')
  await other.goto(base + '/produits/' + second.id)
  await at(other, second.name)
  const otherCart = await add(other)
  assert.equal(otherCart.items[0].product.id, second.id)
  assert.notEqual(otherCart.items[0].id, lineId)
  await cartLink(other, 1).click()
  await row(other, second).waitFor()
  assert.equal(await row(other, product).count(), 0)
  const reloaded = await response(page, 'GET', '/api/cart', () => page.reload())
  assert.equal(reloaded.items.length, 1)
  assert.equal(reloaded.items[0].id, lineId)
  assert.equal(reloaded.item_count, 2)
  ok(current, 'Client B voit uniquement son article ; le panier A conserve 2 unités')
  await otherContext.close()

  const guestContext = await browser.newContext()
  const guest = await guestContext.newPage()
  track(guest)

  for (const [label, viewport] of viewports) {
    current = 'R-' + label
    await page.setViewportSize(viewport)
    await guest.setViewportSize(viewport)
    for (const [mode, route, heading] of [
      ['accueil', '/', 'L’agriculture de demain, aujourd’hui.'],
      ['profil', '/profil', 'Mon profil'],
      ['catalogue', '/catalogue', 'Catalogue'],
      ['produit', '/produits/' + product.id, product.name],
      ['panier', '/panier', 'Mon panier'],
    ]) {
      await page.goto(base + route)
      await at(page, heading)
      await cartLink(page, 2).waitFor()
      if (mode === 'panier') await row(page, product).waitFor()
      if (mode === 'accueil') await page.locator('.product-card').first().waitFor()
      await layout(page, mode)
      const images = page.locator(mode === 'accueil' ? '.hero-image, .category-card img' : '.product-image img')
      await images.evaluateAll(async (elements) => {
        await Promise.all(elements.map((img) => {
          img.loading = 'eager'
          return img.decode()
        }))
      })
      await page.screenshot({ path: path.join(output, label + '-' + mode + '.png'), animations: 'disabled', fullPage: true })
    }
    for (const [mode, heading] of [['connexion', 'Se connecter'], ['inscription', 'Créer un compte']]) {
      await guest.goto(base + '/' + mode)
      await at(guest, heading)
      await layout(guest, mode)
      await guest.screenshot({ path: path.join(output, label + '-' + mode + '.png'), animations: 'disabled', fullPage: true })
    }
    ok(current, viewport.width + ' × ' + viewport.height + ' : sept vues sans débordement ni contrôle masqué')
  }
  await guestContext.close()

  await page.setViewportSize(viewports[0][1])
  current = 'F15'
  const cleared = await response(page, 'DELETE', '/api/cart',
    () => page.getByRole('button', { name: 'Vider le panier' }).click())
  assert.deepEqual(cleared, { items: [], item_count: 0, total: '0.00' })
  await at(page, 'Votre panier est vide')
  await cartLink(page, 0).waitFor()
  ok(current, 'Panier vide, total 0.00 et compteur 0')

  current = 'F16'
  for (const p of [product, second]) {
    const real = await page.request.get(base + '/api/products/' + p.id)
    assert.equal(real.status(), 200)
    assert.equal((await real.json()).data.stock, p.stock)
  }
  ok(current, 'Stocks inchangés sur les deux produits (' + product.stock + ' et ' + second.stock + ')')

  current = 'T-HTTP'
  const unexpected = network.filter((res) => res.status >= 400
    && !(res.scope === 'F10' && res.status === 422 && res.path === '/api/cart/items'))
  assert.deepEqual(unexpected, [])
  assert.deepEqual(assetFailures, [])
  ok(current, network.length + ' réponses API observées dans le navigateur ; seul le 422 attendu')

  current = 'T-JS'
  const errors = consoleProblems.filter((msg) => typeof msg === 'string' || (msg.type === 'error'
    && !(msg.text.includes('status of 422') && msg.url === base + '/api/cart/items')))
  assert.deepEqual(errors, [])
  ok(current, 'Aucune exception JavaScript ni erreur applicative inattendue')
} catch (error) {
  failed = true
  results.push({ id: current, status: 'échoué', observed: String(error) })
  console.error(error)
} finally {
  await browser?.close().catch(console.error)
  try {
    const cleanup = fixtures('cleanup')
    assert.equal(cleanup.remaining, 0)
    ok('CLEAN', 'Comptes, paniers, jetons, catégorie et produits temporaires nettoyés')
  } catch (error) {
    failed = true
    results.push({ id: 'CLEAN', status: 'échoué', observed: String(error) })
    console.error(error)
  }
  for (const id of ['ENV', 'UI', ...ids, ...viewports.map(([label]) => 'R-' + label), 'T-HTTP', 'T-JS']) {
    if (!results.some((entry) => entry.id === id)) results.push({ id, status: 'non exécuté' })
  }
  writeFileSync(path.join(output, 'rapport-e2e.json'), JSON.stringify({ results, network, consoleProblems, assetFailures }, null, 2))
  console.log('Rapport et captures : ' + output)
}
if (failed) process.exitCode = 1
