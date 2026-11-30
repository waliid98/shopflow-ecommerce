import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { guardedRace } from './mysql-lock.mjs'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const cwd = path.join(root, 'backend')
const fixture = fileURLToPath(new URL('./cart-fixtures.php', import.meta.url))
const tag = randomUUID().replaceAll('-', '')
const output = path.join(root, 'cart-validation', 'reviews-' + new Date().toISOString().replaceAll(':', '-'))
const base = 'http://127.0.0.1:5173'
const api = 'http://127.0.0.1:8000'
const worker = 'http://127.0.0.1:8001'
const groups = []
const errors = []
let browser

function fixtures(mode) {
  return JSON.parse(execFileSync('php', [fixture, mode, tag], { cwd, encoding: 'utf8' }))
}

function ok(message) {
  groups.push(message)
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

async function login(page, email, password) {
  await page.goto(base + '/connexion')
  await page.getByLabel('Adresse e-mail').fill(email)
  await page.getByLabel('Mot de passe', { exact: true }).fill(password)
  const awaited = page.waitForResponse((res) => res.url().endsWith('/api/login'))
  await page.getByRole('button', { name: 'Me connecter' }).click()
  const response = await awaited
  assert.equal(response.status(), 200)
  await page.getByRole('heading', { name: 'Mon profil' }).waitFor()
  return (await response.json()).data.token
}

async function send(page, rating, comment) {
  await page.locator('.review-rating-options label[title="' + rating + ' sur 5"]').click()
  assert.ok(await page.getByRole('radio', { name: rating + ' sur 5' }).isChecked())
  await page.getByLabel('Votre commentaire').fill(comment)
  await page.getByRole('button', { name: 'Envoyer pour modération' }).click()
  await page.getByText('Votre avis a été envoyé pour modération.').waitFor()
}

async function moderate(page, comment, action, confirmation) {
  await page.goto(base + '/admin/avis')
  const card = page.locator('article').filter({ hasText: comment })
  await card.getByRole('button', { name: action, exact: true }).click()
  await page.getByText(confirmation, { exact: true }).waitFor()
}

async function capture(page, label, name, url, selector, viewport) {
  await page.setViewportSize(viewport)
  await page.goto(base + url)
  await page.locator(selector).first().waitFor()
  if (name === 'commande') {
    await page.getByRole('button', { name: 'Donner mon avis sur Semences de laitue' }).click()
    await page.getByRole('button', { name: 'Modifier mon avis' }).waitFor()
  }
  assert.ok(await page.evaluate(() => globalThis.document.documentElement.scrollWidth <= globalThis.innerWidth), name + ' déborde')
  await page.screenshot({ path: path.join(output, label + '-' + name + '.png'), fullPage: true, animations: 'disabled' })
}

mkdirSync(output, { recursive: true })
try {
  const data = fixtures('admin-setup')
  assert.equal(data.driver, 'mysql')
  await request(null, 'GET', '/health', undefined, 200, worker)
  browser = await chromium.launch({ channel: 'msedge', headless: true })
  const [admin, client, guest] = await Promise.all([browser.newPage(), browser.newPage(), browser.newPage()])
  for (const page of [admin, client, guest]) {
    page.setDefaultTimeout(18000)
    page.on('pageerror', (error) => errors.push(String(error)))
    page.on('response', (response) => { if (response.status() >= 400) errors.push(response.status() + ' ' + response.url()) })
  }
  const adminToken = await login(admin, data.emails[0], data.password)
  const token = await login(client, data.emails[1], data.password)
  const [primary, secondary] = data.productIds
  const reviewPath = '/products/' + primary + '/reviews'
  const secondaryPath = '/products/' + secondary + '/reviews'
  const message = 'Semences reçues et bien emballées.'
  const revised = 'Nouvelle note après utilisation.'
  const finalComment = 'Avis mis à jour après une seconde utilisation.'
  const raceComment = 'Avis issu de la concurrence MySQL.'

  await request(null, 'POST', reviewPath, { rating: 5, comment: message }, 401)
  await request(token, 'GET', '/admin/reviews', undefined, 403)
  await request(token, 'POST', reviewPath, { rating: 5, comment: message }, 403)
  const address = (await request(token, 'POST', '/addresses', {
    recipient: 'Client temporaire', phone: '+212612345678', line1: '10 rue des Champs', city: 'Rabat', postal_code: '01000',
  }, 201)).data
  for (const id of data.productIds) await request(token, 'POST', '/cart/items', { product_id: id, quantity: 1 })
  const order = (await request(token, 'POST', '/orders', { address_id: address.id, idempotency_key: randomUUID() }, 201)).data
  await request(token, 'POST', reviewPath, { rating: 5, comment: message }, 403)
  for (const status of ['confirmed', 'shipped', 'delivered']) await request(adminToken, 'PATCH', '/admin/orders/' + order.id + '/status', { status })
  await request(token, 'POST', reviewPath, { rating: 2.5, comment: message }, 422)
  ok('Accès · visiteur, rôle client, achat livré et validation de la note')

  const race = await guardedRace(() => [
    request(token, 'POST', secondaryPath, { rating: 4, comment: raceComment }, null),
    request(token, 'POST', secondaryPath, { rating: 4, comment: raceComment }, null, worker),
  ], { fixture, tag, cwd, mode: 'review-lock' })
  assert.deepEqual(race.map(({ status }) => status).sort(), [201, 409])
  assert.equal((await request(null, 'GET', secondaryPath)).data.summary.count, 0)
  ok('Concurrence MySQL · deux soumissions, une seule création et aucune publication prématurée')

  const orderRoute = '/mes-commandes/' + order.id
  await client.goto(base + orderRoute)
  await client.getByRole('button', { name: 'Donner mon avis sur Semences de laitue' }).click()
  await send(client, 5, message)
  const mine = (await request(token, 'GET', '/products/' + primary + '/review')).data.review
  assert.equal(mine.status, 'pending')
  assert.equal((await request(null, 'GET', reviewPath)).data.summary.count, 0)
  await moderate(admin, message, 'Approuver', 'Avis approuvé.')
  await guest.goto(base + '/produits/' + primary)
  await guest.getByText(message, { exact: true }).waitFor()
  await guest.getByText('Achat vérifié', { exact: true }).waitFor()
  const approved = (await request(token, 'GET', '/products/' + primary + '/review')).data.review
  assert.equal((await request(null, 'GET', reviewPath)).data.summary.average, 5)

  await client.goto(base + '/produits/' + primary)
  await client.getByRole('button', { name: 'Modifier mon avis' }).click()
  await send(client, 3, revised)
  assert.equal((await request(null, 'GET', reviewPath)).data.summary.count, 0)
  await request(adminToken, 'PATCH', '/admin/reviews/' + mine.id + '/status', { status: 'approved', revision: approved.revision }, 409)
  await moderate(admin, revised, 'Rejeter', 'Avis rejeté.')
  await client.reload()
  await client.getByText('Refusé', { exact: true }).waitFor()
  await client.getByRole('button', { name: 'Modifier mon avis' }).click()
  await send(client, 4, finalComment)
  await moderate(admin, finalComment, 'Approuver', 'Avis approuvé.')
  const summary = (await request(null, 'GET', reviewPath + '?sort=highest')).data.summary
  assert.equal(summary.average, 4)
  assert.equal(summary.distribution[4], 1)
  await guest.goto(base + '/catalogue')
  const filtered = guest.waitForResponse((response) => new URL(response.url()).searchParams.get('min_rating') === '4')
  await guest.getByLabel('Évaluation minimale').selectOption('4')
  assert.ok((await (await filtered).json()).data.data.some(({ id }) => id === primary))
  await guest.locator('.product-card').filter({ hasText: 'Semences de laitue' }).getByText('4 / 5', { exact: true }).waitFor()
  assert.equal((await request(null, 'GET', '/products?min_rating=5')).data.data.some(({ id }) => id === primary), false)
  ok('Publication et modération · commande livrée, visibilité publique, modification, rejet, réapprobation et filtre catalogue')

  for (const [label, viewport] of [
    ['desktop', { width: 1440, height: 900 }], ['tablette', { width: 768, height: 1024 }], ['mobile', { width: 375, height: 812 }],
  ]) {
    await capture(guest, label, 'produit', '/produits/' + primary, '.review-verified', viewport)
    await capture(client, label, 'commande', orderRoute, '.order-review-list', viewport)
    await capture(admin, label, 'moderation', '/admin/avis', '.review-moderation article', viewport)
  }
  await client.goto(base + '/produits/' + primary)
  await client.getByRole('button', { name: 'Supprimer mon avis' }).click()
  await client.getByRole('button', { name: 'Confirmer la suppression' }).click()
  await client.getByText('Votre avis a été supprimé.').waitFor()
  assert.equal((await request(null, 'GET', reviewPath)).data.summary.count, 0)
  await admin.goto(base + '/admin/avis')
  const raceCard = admin.locator('article').filter({ hasText: raceComment })
  await raceCard.getByRole('button', { name: 'Supprimer', exact: true }).click()
  await raceCard.getByRole('button', { name: 'Confirmer la suppression' }).click()
  await admin.getByText('Avis supprimé.', { exact: true }).waitFor()
  assert.equal((await request(token, 'GET', '/products/' + secondary + '/review')).data.review, null)
  assert.deepEqual(errors, [])
  ok('Edge · suppressions client et admin, 9 captures, aucun débordement ni erreur navigateur')
} catch (error) {
  process.exitCode = 1
  errors.push(String(error))
  console.error(error)
} finally {
  await browser?.close()
  try {
    assert.equal(fixtures('cleanup').remaining, 0)
    ok('Nettoyage des seuls comptes, avis, commandes et produits temporaires')
  } catch (error) {
    process.exitCode = 1
    errors.push(String(error))
    console.error(error)
  }
  writeFileSync(path.join(output, 'rapport-avis.json'), JSON.stringify({ groups, errors }, null, 2))
  console.log('Rapport et captures : ' + output)
}
