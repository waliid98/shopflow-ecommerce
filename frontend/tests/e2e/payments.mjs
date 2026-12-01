import assert from 'node:assert/strict'
import { execFileSync, spawn } from 'node:child_process'
import { createHmac, randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { mkdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { guardedRace } from './mysql-lock.mjs'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const cwd = path.join(root, 'backend')
const fixture = fileURLToPath(new URL('./cart-fixtures.php', import.meta.url))
const base = 'http://127.0.0.1:5173'
const api = 'http://127.0.0.1:8000'
const tag = randomUUID().replaceAll('-', '')
const secret = 'whsec_agrinova_local_fixture'
const output = path.join(root, 'cart-validation', 'payments-' + new Date().toISOString().replaceAll(':', '-'))
const results = []
const errors = []
const workers = []
let browser

function fixtures(mode) {
  return JSON.parse(execFileSync('php', [fixture, mode, tag], { cwd, encoding: 'utf8' }))
}

function ok(message) {
  results.push(message)
  console.log(message)
}

async function worker() {
  const socket = createServer().listen(0, '127.0.0.1')
  await once(socket, 'listening')
  const host = '127.0.0.1:' + socket.address().port
  await new Promise((resolve, reject) => socket.close((error) => error ? reject(error) : resolve()))
  const child = spawn('php', ['-S', host, path.join(cwd, 'vendor/laravel/framework/src/Illuminate/Foundation/resources/server.php')], {
    cwd: path.join(cwd, 'public'), windowsHide: true, stdio: 'ignore',
    env: { ...process.env, STRIPE_SECRET: 'sk_test_agrinova_fake', STRIPE_WEBHOOK_SECRET: secret, STRIPE_FRONTEND_URL: base },
  })
  workers.push(child)
  const url = 'http://' + host
  for (let i = 0; i < 40; i++) {
    if (child.exitCode !== null) throw new Error('Le serveur PHP de test a quitté.')
    try {
      const response = await fetch(url + '/api/payment-options', { signal: AbortSignal.timeout(1000) })
      if (response.ok && (await response.json()).data.stripe_test_enabled) return url
    } catch {
      // Wait for the isolated PHP process to accept local requests.
    }
    await delay(150)
  }
  throw new Error('Le serveur PHP de test ne répond pas.')
}

async function request(token, method, route, data, status = 200, server = api, signature) {
  const result = await fetch(server + '/api' + route, {
    method, signal: AbortSignal.timeout(12000),
    headers: { Accept: 'application/json', 'Content-Type': 'application/json',
      ...(token && { Authorization: 'Bearer ' + token }), ...(signature && { 'Stripe-Signature': signature }) },
    body: typeof data === 'string' ? data : data === undefined ? undefined : JSON.stringify(data),
  })
  assert.equal(result.status, status, method + ' ' + route)
  return (await result.json()).data
}

function event(server, identifier, type, object, status = 200, signature = true) {
  const body = JSON.stringify({ id: 'evt_' + tag + '_' + identifier, livemode: false, type, data: { object } })
  const timestamp = Math.floor(Date.now() / 1000)
  const digest = signature ? createHmac('sha256', secret).update(timestamp + '.' + body).digest('hex') : 'bad'
  return request(null, 'POST', '/stripe/webhook', body, status, server, 't=' + timestamp + ',v1=' + digest)
}

function session(details, status, paid = false) {
  return {
    id: 'cs_test_fixture_' + tag + '_' + details.id, mode: 'payment', status, payment_status: paid ? 'paid' : 'unpaid',
    payment_intent: 'pi_fixture_' + tag + '_' + details.id, client_reference_id: details.orderReference,
    amount_total: details.amount, currency: 'mad', livemode: false, metadata: { agrinova_payment: details.paymentReference },
  }
}

async function login(page, email, password) {
  await page.goto(base + '/connexion')
  await page.getByLabel('Adresse e-mail').fill(email)
  await page.getByLabel('Mot de passe', { exact: true }).fill(password)
  const loginRequest = page.waitForResponse((response) => response.url().endsWith('/api/login'))
  await page.getByRole('button', { name: 'Me connecter' }).click()
  const response = await loginRequest
  assert.equal(response.status(), 200)
  await page.getByRole('heading', { name: 'Mon profil' }).waitFor()
  return (await response.json()).data.token
}

mkdirSync(output, { recursive: true })
try {
  const data = fixtures('admin-setup')
  assert.equal(data.driver, 'mysql')
  const [gateway, peer] = await Promise.all([worker(), worker()])
  browser = await chromium.launch({ channel: 'msedge', headless: true })
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
  const admin = await browser.newPage()
  for (const tab of [page, admin]) {
    tab.setDefaultTimeout(18000)
    tab.on('pageerror', (error) => errors.push(String(error)))
    tab.on('response', (response) => { if (response.status() >= 400) errors.push(response.status() + ' ' + response.url()) })
  }

  const token = await login(page, data.emails[1], data.password)
  const adminToken = await login(admin, data.emails[0], data.password)
  const [product] = data.productIds
  const getStock = async () => (await request(null, 'GET', '/products/' + product)).stock
  const add = () => request(token, 'POST', '/cart/items', { product_id: product, quantity: 1 })
  const address = await request(token, 'POST', '/addresses', {
    recipient: 'Client temporaire', phone: '+212612345678', line1: '10 rue des Champs', city: 'Rabat', postal_code: '01000',
  }, 201)
  const startStock = await getStock()

  let checkout
  let details
  await page.route('**/api/payment-options', (route) => route.fulfill({ json: { data: { stripe_test_enabled: true } } }))
  await page.route('**/api/orders', async (route) => {
    const response = await route.fetch({ url: gateway + '/api/orders' })
    checkout = (await response.json()).data
    await route.fulfill({ response })
  }, { times: 1 })
  await page.route('**/api/orders/*/payment/session', async (route) => {
    details = fixtures('payment-start')
    await route.fulfill({ json: { data: { url: 'https://checkout.stripe.com/agrinova-fixture' } } })
  })
  await page.route('https://checkout.stripe.com/**', (route) => route.fulfill({
    status: 302, headers: { Location: base + '/paiement/' + details.id + '/retour' },
  }))

  await add()
  await page.goto(base + '/checkout')
  await page.getByRole('radio', { name: 'Carte bancaire (test Stripe)' }).check()
  await page.screenshot({ path: path.join(output, 'desktop-checkout.png'), fullPage: true })
  await page.getByRole('button', { name: 'Confirmer ma commande' }).click()
  await page.getByRole('heading', { name: 'Paiement en attente' }).waitFor()
  assert.equal(checkout.id, details.id)
  assert.equal(details.amount, 29900)
  assert.equal(await getStock(), startStock - 1)
  await request(adminToken, 'GET', '/orders/' + details.id + '/payment', undefined, 404)
  await request(adminToken, 'PATCH', '/admin/orders/' + details.id + '/status', { status: 'confirmed' }, 409)

  const paid = session(details, 'complete', true)
  await event(gateway, 'bad', 'checkout.session.completed', paid, 400, false)
  await event(gateway, 'wrong_amount', 'checkout.session.completed', { ...paid, amount_total: 1 }, 422)
  await guardedRace(() => [
    event(gateway, 'paid', 'checkout.session.completed', paid),
    event(peer, 'paid', 'checkout.session.completed', paid),
  ], { fixture, tag, cwd, mode: 'payment-lock' })
  await page.getByRole('button', { name: 'Actualiser le statut' }).click()
  await page.getByRole('heading', { name: 'Paiement confirmé' }).waitFor()
  assert.equal(await getStock(), startStock - 1)
  await admin.goto(base + '/admin/commandes/' + details.id)
  await admin.getByText('Paiement confirmé · Stripe test').waitFor()
  await request(adminToken, 'PATCH', '/admin/orders/' + details.id + '/status', { status: 'confirmed' })
  assert.equal(await getStock(), startStock - 1)
  ok('Edge/MySQL · checkout carte simulé, retour non probant, isolation et webhook valide, invalide et concurrent')

  async function reserve() {
    await add()
    return request(token, 'POST', '/orders', { address_id: address.id, idempotency_key: randomUUID(), payment_method: 'stripe_card' }, 201, gateway)
  }

  const cancelled = await reserve()
  await page.goto(base + '/paiement/' + cancelled.id + '/annulation')
  await page.getByRole('button', { name: 'Annuler le paiement', exact: true }).click()
  await page.getByRole('button', { name: 'Confirmer l’annulation du paiement' }).click()
  await page.getByRole('heading', { name: 'Paiement annulé' }).waitFor()
  assert.equal(await getStock(), startStock - 1)

  const failed = await reserve()
  const declined = fixtures('payment-start')
  await event(gateway, 'declined', 'payment_intent.payment_failed', {
    id: 'pi_fixture_' + tag + '_' + declined.id, amount: declined.amount, currency: 'mad', livemode: false,
    metadata: { agrinova_payment: declined.paymentReference },
  })
  assert.equal(await getStock(), startStock - 2)
  await guardedRace(() => [
    event(gateway, 'expired', 'checkout.session.expired', session(declined, 'expired')),
    event(peer, 'expired_duplicate', 'checkout.session.expired', session(declined, 'expired')),
  ], { fixture, tag, cwd, mode: 'payment-lock' })
  assert.equal(await getStock(), startStock - 1)
  ok('MySQL · annulation et refus réessayable, expiration concurrente et restitution unique du stock')

  for (const [label, viewport] of [
    ['desktop', { width: 1440, height: 900 }], ['tablette', { width: 768, height: 1024 }], ['mobile', { width: 375, height: 812 }],
  ]) {
    await page.setViewportSize(viewport)
    for (const [name, id, route, heading] of [
      ['confirmation', details.id, 'retour', 'Paiement confirmé'],
      ['annulation', cancelled.id, 'annulation', 'Paiement annulé'],
      ['echec', failed.id, 'echec', 'Paiement échoué'],
    ]) {
      await page.goto(base + '/paiement/' + id + '/' + route)
      await page.getByRole('heading', { name: heading }).waitFor()
      assert.ok(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth))
      await page.screenshot({ path: path.join(output, label + '-' + name + '.png'), fullPage: true, animations: 'disabled' })
    }
  }
  await page.goto(base + '/mes-commandes')
  await page.getByText('Paiement confirmé', { exact: false }).waitFor()
  assert.deepEqual(errors, [])
  ok('Edge · historique et suivi client/admin, 10 captures dont les trois états sur desktop, tablette et mobile')
} catch (error) {
  process.exitCode = 1
  errors.push(String(error))
  console.error(error)
} finally {
  await browser?.close()
  for (const child of workers) {
    if (child.exitCode === null) {
      const stopped = once(child, 'close')
      child.kill()
      await stopped
    }
  }
  try {
    assert.equal(fixtures('cleanup').remaining, 0)
    ok('Nettoyage des seuls paiements, événements, commandes et autres enregistrements temporaires')
  } catch (error) {
    process.exitCode = 1
    errors.push(String(error))
    console.error(error)
  }
  writeFileSync(path.join(output, 'rapport-paiement.json'), JSON.stringify({ results, errors }, null, 2))
  console.log('Rapport et captures : ' + output)
}
