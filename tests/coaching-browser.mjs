// Run after npm run build. All writes are scoped to a fresh, disposable API.
import { chromium, expect } from '@playwright/test'
import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

assert(existsSync('dist/index.html'), 'Build the client before running the coaching browser test.')
const socket = createServer().listen(0, '127.0.0.1')
await once(socket, 'listening')
const port = socket.address().port
await new Promise(resolve => socket.close(resolve))
const site = 'http://127.0.0.1:' + port
const dir = mkdtempSync(join(tmpdir(), 'gymsync-coaching-'))
const server = spawn(process.execPath, ['src/server/index.ts', '--built'], {
  env: { ...process.env, NODE_ENV: 'test', DEMO: 'true', DEMO_DATE: '2026-12-27', MONGODB_URI: '',
    APP_ORIGIN: site, DATA_DIR: dir, HOST: '127.0.0.1', PORT: String(port) },
  stdio: ['ignore', 'pipe', 'inherit']
})
let browser
const errors = []
const button = (page, name) => page.getByRole('button', { name, exact: typeof name === 'string' })
async function openPage(width) {
  const page = await browser.newPage({ viewport: { width, height: 844 }, locale: 'en-IN', timezoneId: 'Asia/Kolkata' })
  page.setDefaultTimeout(8000)
  page.on('pageerror', error => errors.push(error.message))
  page.on('response', res => {
    const path = new URL(res.url()).pathname
    if (path.startsWith('/api/') && res.status() >= 400) errors.push(res.status() + ' ' + path)
  })
  return page
}
async function state(page, qr = '') {
  const response = await page.request.get(site + '/api/state' + (qr ? '?q=' + encodeURIComponent(qr) : ''))
  assert.equal(response.status(), 200)
  return response.json()
}
async function fits(page) {
  await page.evaluate(() => document.fonts.ready)
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), 'Horizontal page overflow')
}
try {
  await Promise.race([once(server.stdout, 'data'), once(server, 'exit').then(() => { throw Error('Test API failed to start') })])
  browser = await chromium.launch({ headless: true, channel: process.env.CHROME_CHANNEL || (existsSync(chromium.executablePath()) ? undefined : 'chrome') })
  const owner = await openPage(1440)
  await owner.goto(site)
  await expect(owner.getByRole('heading', { name: 'Dashboard', exact: true })).toBeVisible()
  const { b, today } = await state(owner)
  async function ownerAction(action, payload) {
    const response = await owner.request.post(site + '/api/actions?branch=' + b.id, {
      headers: { Origin: site, 'X-GymSync': '1' }, data: { action, payload, key: randomUUID() }
    })
    assert.equal(response.status(), 200, action + ': ' + await response.text())
  }
  assert.equal(today, '2026-12-27')
  const asha = b.members.find(m => m.mobile === '9000000001')
  const gym = b.terms.find(t => t.memberId === asha.id && t.type === 'Gym')
  const pt = b.terms.find(t => t.memberId === asha.id && t.type === 'PT')
  const prior = b.visits.filter(v => v.memberId === asha.id && !v.void)
  assert(pt && gym && prior.every(v => v.out), 'Expected the seeded PT pack and no open visit for Asha')

  const coach = await openPage(390)
  await coach.clock.install()
  await coach.goto(site + '/#login')
  await button(coach, 'trainer').click()
  await expect(coach.getByRole('heading', { name: 'My clients', exact: true })).toBeVisible()
  await expect(coach.getByText('0/12 used', { exact: false })).toBeVisible()
  await fits(coach)
  await button(coach, 'Complete').click()
  const dialog = coach.getByRole('dialog')
  await expect(dialog).toContainText('Asha Rao')
  await dialog.getByLabel('Session note').fill('Practice session, supervised')
  await button(dialog, 'Confirm').click()
  await expect(coach.getByText('1/12 used', { exact: false })).toBeVisible()
  await coach.reload()
  await expect(coach.getByText('11 left', { exact: true })).toBeVisible()
  const trainer = await state(coach)
  assert.equal(trainer.b.sessionsThisMonth, 1)
  assert.equal(trainer.b.appointments.filter(a => a.termId === pt.id && a.status === 'completed').length, 1)
  console.log('PASS S16 trainer phone: appointment completed, 1/12 used, 11 left after reload')

  const phone = await openPage(360)
  await phone.addInitScript(() => {
    if ('Notification' in window) Object.defineProperty(Notification, 'permission', { get: () => 'denied' })
  })
  const gate = b.qr.gate
  await phone.goto(site + '/?q=' + encodeURIComponent(gate))
  await button(phone, 'Sign in to check in').click()
  await button(phone, /Fill Asha/).click()
  await button(phone, 'Sign in').click()
  const text = await phone.getByText(/Demo inbox/).innerText()
  await phone.getByLabel('Verification code').fill(text.match(/\d{6}/)[0])
  await button(phone, 'Verify and continue').click()
  await expect(phone.getByRole('heading', { name: 'Asha Rao' })).toBeVisible()
  await fits(phone)
  const enter = button(phone, 'Check in at Atlas Club')
  await enter.click()
  await expect(phone.getByText(/^Checked in at /)).toBeVisible()
  await enter.click()
  await expect(phone.getByText(/^Already checked in at /)).toBeVisible()
  const scanned = (await state(phone, gate)).b
  assert.equal(scanned.visits.filter(v => !v.void).length, prior.length + 1)
  assert.equal(scanned.visits.filter(v => !v.void && !v.out && v.source === 'QR').length, 1)
  assert.equal(scanned.terms.find(t => t.id === pt.id).used, 1)
  console.log('PASS S14 member gate: two scans, one new visit, no PT consumed')

  await button(phone, 'Classes').click()
  const zumba = phone.locator('.tr-class').filter({ hasText: 'Zumba' })
  await button(zumba, 'Book a spot').click()
  await expect(zumba.getByText('Booked', { exact: true })).toBeVisible()
  await phone.reload()
  await expect(zumba.getByText('Booked', { exact: true })).toBeVisible()
  await fits(phone)
  const booked = (await state(phone, gate)).b
  const lesson = booked.classes.find(c => c.name === 'Zumba')
  assert.equal(lesson.taken, 1)
  assert.equal(booked.reservations.filter(r => r.classId === lesson.id && r.status === 'booked').length, 1)
  assert.equal(booked.visits.length, scanned.visits.length)
  console.log('PASS S11/S14 member: Zumba seat persisted without extra check-in')
  await button(zumba, 'Cancel').click()
  await button(phone.getByRole('dialog'), 'Confirm cancellation').click()
  await expect(phone.getByRole('dialog')).toContainText('The cancellation window has closed')
  assert.equal(errors.pop(), '409 /api/actions')
  await button(phone.getByRole('dialog'), 'Close').click()
  await expect(zumba.getByText('Booked', { exact: true })).toBeVisible()
  const tomorrow = phone.locator('.tr-class').filter({ hasText: 'Strength circuit' })
  await button(tomorrow, 'Book a spot').click()
  await button(tomorrow, 'Cancel').click()
  await button(phone.getByRole('dialog'), 'Confirm cancellation').click()
  await expect(button(tomorrow, 'Book a spot')).toBeVisible()
  const roster = (await state(phone, gate)).b.classes
  assert.equal(roster.find(c => c.id === lesson.id).taken, 1)
  assert.equal(roster.find(c => c.name === 'Strength circuit').taken, 0)
  console.log('PASS S14 phone: late cancellation blocked, eligible cancellation returned its seat')

  await button(phone, 'Home').click()
  const reminders = phone.getByRole('switch', { name: /Renewal reminders/ })
  if (!await reminders.isChecked()) await reminders.click()
  await expect(reminders).toBeChecked()
  await expect(phone.getByText(/Device notifications are unavailable or blocked/)).toBeVisible()
  console.log('PASS S13/S22 denied device permission: in-portal fallback is visible')
  await ownerAction('upi.save', { enabled: false, password: 'GymSync-demo-2026' })
  await phone.reload()
  await button(phone, 'Renew plan').click()
  const sheet = phone.getByRole('dialog')
  await sheet.getByRole('radio', { name: /Quarterly/ }).check()
  await expect(sheet.locator('option[value="UPI"]')).toBeDisabled()
  console.log('PASS S09/S22 missing payee disables UPI but keeps desk renewal available')
  await sheet.getByLabel('How would you like to pay?').selectOption('Desk')
  await button(sheet, 'Request renewal').click()
  await expect(phone.getByText('Awaiting approval', { exact: true })).toBeVisible()
  await phone.reload()
  await expect(phone.getByText('Awaiting approval', { exact: true })).toBeVisible()
  const pending = (await state(owner)).b
  const requests = pending.renewals.filter(r => r.memberId === asha.id && r.status === 'pending')
  assert.equal(requests.length, 1)
  assert.equal(requests[0].method, 'Desk')
  assert.equal(requests[0].plan.name, 'Quarterly')
  assert.equal(requests[0].total, 270000)
  assert.equal(pending.terms.length, b.terms.length)
  assert.equal(pending.terms.find(t => t.id === gym.id).end, gym.end)
  assert.equal(pending.bills.length, b.bills.length)
  assert.equal(pending.payments.length, b.payments.length)
  assert.deepEqual(errors, [])
  console.log('PASS S11/S22 renewal: one ₹2,700 desk request, no joining charge, new term or cash before review')

  await owner.setViewportSize({ width: 768, height: 1024 })
  await owner.goto(site + '/#checkin')
  await owner.reload()
  const unique = visits => new Set(visits.filter(v => v.date === today && !v.void).map(v => v.memberId)).size
  const people = unique(pending.visits)
  const register = owner.getByText(new RegExp('^' + people + ' unique visitors'))
  await expect(register).toBeVisible()
  const checkout = button(owner.locator('tr').filter({ hasText: 'Asha Rao' }), 'Check out')
  await expect(checkout).toHaveCount(1)
  await checkout.press('Enter')
  await expect(checkout).toHaveCount(0)
  const lookup = owner.getByLabel('Member number, card or mobile')
  await expect(lookup).toBeFocused()
  await owner.keyboard.type(asha.mobile)

  // Commit the first request on the isolated API, then drop only its reply.
  const keys = []
  await owner.route('**/api/actions*', async route => {
    const body = route.request().postDataJSON()
    if (body.action !== 'training.checkin') return route.continue()
    keys.push(body.key)
    if (keys.length > 1) return route.continue()
    const committed = await route.fetch()
    assert.equal(committed.status(), 200)
    await route.abort('connectionreset')
  })
  await owner.keyboard.press('Enter')
  await expect(owner.getByRole('alert')).toContainText('Connection lost')
  await expect(owner.locator('.tr-confirm')).toHaveCount(0)
  await expect(lookup).toHaveValue(asha.mobile)
  await lookup.press('Enter')
  await expect(owner.locator('.tr-confirm')).toContainText('Checked in')
  assert.equal(keys.length, 2)
  assert.equal(keys[0], keys[1])
  const after = (await state(owner)).b
  assert.equal(unique(after.visits), people)
  assert.equal(after.visits.length, pending.visits.length + 1)
  assert.equal(after.visits.filter(v => v.memberId === asha.id && !v.void && !v.out).length, 1)
  assert.equal(after.terms.find(t => t.id === pt.id).used, 1)
  await expect(register).toBeVisible()
  await fits(owner)
  console.log('PASS S14/S22 tablet keyboard checkout and re-entry: dropped response, same retry key, one visit, stable unique and PT counts')

  await owner.goto(site + '/#reminders')
  await owner.evaluate(() => { window.open = () => null })
  await button(owner, 'Send').first().click()
  const preview = owner.getByRole('dialog')
  await button(preview, 'Open WhatsApp').click()
  await expect(preview.getByRole('alert')).toContainText('blocked WhatsApp')
  await expect(button(preview, 'Copy')).toBeVisible()
  const sentCount = branch => branch.jobs.filter(j => j.channel === 'whatsapp' && j.status === 'sent').length
  assert.equal(sentCount((await state(owner)).b), sentCount(after))
  assert.deepEqual(errors, [])
  console.log('PASS S13/S22 blocked WhatsApp: copy fallback, nothing marked sent')

  const client = coach.locator('.tr-choice').filter({ hasText: asha.number })
  await expect(client.locator('visible=true').first()).toBeVisible()
  await ownerAction('training.transfer', { memberIds: [asha.id], trainerId: '' })
  assert.equal((await state(coach)).b.members.some(m => m.id === asha.id), false)
  await coach.clock.fastForward(21000)
  await expect(client).toHaveCount(0)
  await expect(coach.locator('body')).not.toContainText(asha.number)
  console.log('PASS S15/S22 reassignment: API immediately denies old trainer; open phone refreshes in one poll')
  await phone.close()
  await ownerAction('qr.replace', { key: 'gate' })
  const stale = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await stale.goto(site + '/?q=' + encodeURIComponent(gate))
  await expect(stale.getByText(/Ask the front desk for the current QR/)).toBeVisible()
  await expect(stale.locator('body')).not.toContainText('Asha Rao')
  assert.deepEqual(errors, [])
  console.log('PASS S10/S22 rotated poster: obsolete URL directs visitor to the desk without private data')
} finally {
  await browser?.close()
  if (server.exitCode == null && server.signalCode == null) {
    const stopped = once(server, 'exit')
    server.kill()
    await stopped
  }
  rmSync(dir, { recursive: true, force: true, maxRetries: 4 })
}
