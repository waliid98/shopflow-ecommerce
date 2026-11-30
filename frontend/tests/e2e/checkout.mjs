import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { createInterface } from 'node:readline'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const base = 'http://127.0.0.1:5173'
const api = 'http://127.0.0.1:8000'
const worker = 'http://127.0.0.1:8001'
const tag = randomUUID().replaceAll('-', '')
const output = path.join(root, 'cart-validation', 'checkout-' + new Date().toISOString().replaceAll(':', '-'))
const fixture = fileURLToPath(new URL('./cart-fixtures.php', import.meta.url))
const cwd = path.join(root, 'backend')
const results = []
const errors = []
const address = { recipient: 'Client de test', phone: '+212612345678', line1: '10 rue des Champs', city: 'Rabat', postal_code: '01000' }
let browser

function fixtures(mode) {
  return JSON.parse(execFileSync('php', [fixture, mode, tag], { cwd, encoding: 'utf8' }))
}

function ok(message) {
  results.push(message)
  console.log(message)
}

async function request(token, method, url, body, status = 200, server = api) {
  const response = await fetch(server + '/api' + url, {
    method, signal: AbortSignal.timeout(10000),
    headers: { Accept: 'application/json', 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (status !== null) assert.equal(response.status, status, method + ' ' + url)
  return { status: response.status, data: response.status === 204 ? undefined : (await response.json()).data }
}

function checkout(addressId) {
  return { address_id: addressId, idempotency_key: randomUUID() }
}

async function guardedRace(action) {
  const lock = spawn('php', [fixture, 'lock', tag], { cwd, stdio: ['pipe', 'pipe', 'inherit'] })
  const closed = once(lock, 'close')
  try {
    const lines = createInterface({ input: lock.stdout })
    try {
      let ready = false
      for await (const line of lines) {
        if (line === 'LOCKED') {
          ready = true
          break
        }
      }
      assert.ok(ready, 'Verrou de test indisponible')
    } finally {
      lines.close()
    }
    let completed = false
    const requests = Promise.all(action()).finally(() => { completed = true })
    requests.catch(() => {})
    await delay(500)
    const completedWhileLocked = completed
    lock.stdin.end()
    const responses = await requests
    assert.equal(await closed.then(([code]) => code), 0)
    assert.equal(completedWhileLocked, false, 'Les requêtes doivent attendre le verrou MySQL')
    return responses
  } finally {
    if (!lock.stdin.destroyed) lock.stdin.end()
    await closed
  }
}

async function screenshot(page, label, name, selector) {
  const target = page.locator(selector).first()
  await target.scrollIntoViewIfNeeded()
  assert.ok(await target.isVisible(), name + ': ' + selector)
  assert.ok(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), name + ' dépasse la largeur')
  await page.evaluate(() => globalThis.scrollTo(0, 0))
  await page.screenshot({ path: path.join(output, label + '-' + name + '.png'), fullPage: true, animations: 'disabled' })
}

mkdirSync(output, { recursive: true })
try {
  const data = fixtures('setup')
  assert.equal(data.driver, 'mysql')
  await request(null, 'GET', '/health', undefined, 200, worker)
  const [email1, email2] = data.emails
  const login = (email) => request(null, 'POST', '/login', { email, password: data.password })
  const [{ data: first }, { data: second }] = await Promise.all([login(email1), login(email2)])
  const a = first.token
  const b = second.token
  const [productId, secondProductId] = data.productIds
  const getStock = async () => (await request(null, 'GET', '/products/' + productId)).data.stock
  const [{ data: addressA }, { data: addressB }] = await Promise.all([
    request(a, 'POST', '/addresses', address, 201),
    request(b, 'POST', '/addresses', { ...address, recipient: 'Autre client' }, 201),
  ])
  await request(null, 'GET', '/orders', undefined, 401)
  await request(b, 'POST', '/orders', checkout(addressA.id), 404)
  await request(b, 'PATCH', '/addresses/' + addressA.id, { city: 'Agadir' }, 404)
  await request(b, 'DELETE', '/addresses/' + addressA.id, undefined, 404)
  assert.deepEqual((await request(a, 'GET', '/addresses')).data.map((entry) => entry.id), [addressA.id])
  await request(a, 'POST', '/orders', checkout(addressA.id), 422)
  ok('HTTP MySQL · panier vide, authentification et isolation des adresses')

  const stock = await getStock()
  const quantity = stock - 1
  const add = (token, count) => request(token, 'POST', '/cart/items', { product_id: productId, quantity: count })
  await add(a, quantity)
  await add(b, quantity)
  const payloads = [checkout(addressA.id), checkout(addressB.id)]
  const race = await guardedRace(() => [
    request(a, 'POST', '/orders', payloads[0], null),
    request(b, 'POST', '/orders', payloads[1], null, worker),
  ])
  assert.deepEqual(race.map(({ status }) => status).sort(), [201, 422])
  const won = race.findIndex(({ status }) => status === 201)
  const tokens = [a, b]
  const winningToken = tokens[won]
  const losingToken = tokens[1 - won]
  const order = race[won].data
  assert.equal(await getStock(), 1)
  assert.equal((await request(losingToken, 'GET', '/cart')).data.item_count, quantity)
  assert.equal((await request(winningToken, 'GET', '/cart')).data.item_count, 0)
  assert.equal((await request(winningToken, 'POST', '/orders', payloads[won])).data.id, order.id)
  assert.equal((await request(losingToken, 'GET', '/orders')).data.total, 0)
  const orderPath = '/orders/' + order.id
  await request(losingToken, 'GET', orderPath, undefined, 404)
  await request(losingToken, 'PATCH', orderPath + '/cancel', undefined, 404)
  ok('HTTP MySQL · deux workers, concurrence stock 201/422, rejeu et isolation des commandes')

  const cancellations = await guardedRace(() => [
    request(winningToken, 'PATCH', orderPath + '/cancel', undefined, null),
    request(winningToken, 'PATCH', orderPath + '/cancel', undefined, null, worker),
  ])
  assert.deepEqual(cancellations.map(({ status }) => status).sort(), [200, 409])
  assert.equal(await getStock(), stock)
  await request(losingToken, 'DELETE', '/cart', undefined)
  await add(a, 2)
  const samePayload = checkout(addressA.id)
  const duplicates = await guardedRace(() => [
    request(a, 'POST', '/orders', samePayload, null),
    request(a, 'POST', '/orders', samePayload, null, worker),
  ])
  assert.deepEqual(duplicates.map(({ status }) => status).sort(), [200, 201])
  assert.equal(duplicates[0].data.id, duplicates[1].data.id)
  assert.equal(await getStock(), stock - 2)
  await request(a, 'PATCH', '/orders/' + duplicates[0].data.id + '/cancel')
  assert.equal(await getStock(), stock)
  ok('HTTP MySQL · annulation concurrente et doubles soumissions sans double mouvement de stock')

  await add(a, 1)
  await request(a, 'POST', '/cart/items', { product_id: secondProductId, quantity: 1 })
  const { data: rollbackOrder } = await request(a, 'POST', '/orders', checkout(addressA.id), 201)
  fixtures('overflow')
  await request(a, 'PATCH', '/orders/' + rollbackOrder.id + '/cancel', undefined, 500)
  assert.equal(await getStock(), stock - 1)
  assert.equal((await request(a, 'GET', '/orders/' + rollbackOrder.id)).data.status, 'pending')
  fixtures('reset-stock')
  await request(a, 'PATCH', '/orders/' + rollbackOrder.id + '/cancel')
  assert.equal(await getStock(), stock)
  ok('HTTP MySQL · rollback d’une annulation après une première écriture de stock')

  await add(a, 2)
  browser = await chromium.launch({ channel: 'msedge', headless: true })
  const page = await browser.newPage()
  page.on('pageerror', (error) => errors.push(String(error)))
  page.on('response', (response) => { if (response.status() >= 400) errors.push(response.status() + ' ' + response.url()) })
  await page.goto(base + '/panier')
  await page.getByLabel('Adresse e-mail').fill(email1)
  await page.getByLabel('Mot de passe', { exact: true }).fill(data.password)
  await page.getByRole('button', { name: 'Me connecter' }).click()
  await page.getByRole('link', { name: 'Passer la commande' }).click()
  await page.getByRole('button', { name: 'Ajouter une adresse' }).click()
  await page.getByLabel('Nom du destinataire').fill('Livraison de test')
  await page.getByLabel('Téléphone').fill(address.phone)
  await page.getByLabel('Adresse', { exact: true }).fill(address.line1)
  await page.getByLabel('Ville').fill('Agadir')
  await page.getByLabel('Code postal').fill('80000')
  await page.getByRole('button', { name: 'Enregistrer l’adresse' }).click()
  const added = page.locator('.address-option').filter({ hasText: 'Livraison de test' })
  await added.getByRole('button', { name: 'Modifier' }).click()
  await page.getByLabel('Ville').fill('Marrakech')
  await page.getByRole('button', { name: 'Enregistrer l’adresse' }).click()
  await added.getByText(/Marrakech/).waitFor()
  const initial = page.locator('.address-option').filter({ hasText: 'Client de test' })
  await initial.getByRole('button', { name: 'Supprimer' }).click()
  await initial.getByRole('button', { name: 'Confirmer la suppression' }).click()
  await initial.waitFor({ state: 'detached' })

  const sizes = [
    ['desktop', { width: 1440, height: 900 }],
    ['tablette', { width: 768, height: 1024 }],
    ['mobile', { width: 375, height: 812 }],
  ]
  for (const [label, viewport] of sizes) {
    await page.setViewportSize(viewport)
    await screenshot(page, label, 'checkout', '.order-summary button')
  }
  let original
  let originalStatus
  await page.route('**/api/orders', async (route) => {
    const response = await route.fetch()
    originalStatus = response.status()
    original = (await response.json()).data
    await route.abort()
  }, { times: 1 })
  await page.getByRole('button', { name: 'Confirmer ma commande' }).click()
  await page.getByRole('alert').filter({ hasText: 'Réessayez avec la même tentative' }).waitFor()
  assert.equal(originalStatus, 201)
  await page.reload()
  const confirmedResponse = page.waitForResponse((response) => response.url().endsWith('/api/orders') && response.request().method() === 'POST')
  await page.getByRole('button', { name: 'Réessayer la validation' }).click()
  const confirmed = await confirmedResponse
  assert.equal(confirmed.status(), 200)
  const receipt = (await confirmed.json()).data
  assert.equal(receipt.id, original.id)
  ok('Edge · reprise de la même commande après perte de réponse et rechargement')
  assert.ok(receipt.reference.startsWith('AG-'))
  assert.equal(receipt.delivery_address.city, 'Marrakech')
  assert.equal(receipt.total, '598.00')
  assert.equal(await getStock(), stock - 2)
  await page.getByRole('link', { name: 'Panier, 0 articles', exact: true }).waitFor()
  await page.getByRole('heading', { name: 'Commande enregistrée' }).waitFor()

  for (const [label, viewport] of sizes) {
    await page.setViewportSize(viewport)
    for (const [name, route, selector] of [
      ['confirmation', '/commande/confirmation/' + receipt.id, '.order-meta h2'],
      ['historique', '/mes-commandes', '.order-list-link'],
      ['commande', '/mes-commandes/' + receipt.id, '.order-progress [aria-current="step"]'],
    ]) {
      await page.goto(base + route)
      await screenshot(page, label, name, selector)
    }
  }
  await page.getByRole('button', { name: 'Annuler la commande' }).click()
  await page.getByRole('button', { name: 'Confirmer l’annulation' }).click()
  await page.getByRole('status').filter({ hasText: 'Annulée' }).waitFor()
  assert.equal(await getStock(), stock)
  assert.equal(await page.getByRole('button', { name: 'Annuler la commande' }).count(), 0)
  assert.deepEqual(errors, [])
  ok('Edge · carnet d’adresses, checkout, confirmation, historique, suivi et annulation')
  ok('Responsive · 4 pages sur 3 tailles, 12 captures, aucune erreur navigateur')
} catch (error) {
  process.exitCode = 1
  errors.push(String(error))
  console.error(error)
} finally {
  await browser?.close()
  try {
    assert.equal(fixtures('cleanup').remaining, 0)
    ok('Nettoyage · seuls les comptes, jetons, paniers, commandes, adresses et produits de test ont été supprimés')
  } catch (error) {
    process.exitCode = 1
    errors.push(String(error))
    console.error(error)
  }
  writeFileSync(path.join(output, 'rapport-checkout.json'), JSON.stringify({ results, errors }, null, 2))
  console.log('Rapport et captures : ' + output)
}
