import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { addDays, due, emptyBranch, starterPlans, type Ctx } from '../src/server/core.ts'
import { trainingAction, seedTraining } from '../src/server/training.ts'

// Redirect the adapter before it is loaded; never touch a configured gym.
const dir = mkdtempSync(join(tmpdir(), 'setlane-training-'))
const saved = { ...process.env }
process.env.DATA_DIR = dir
process.env.NODE_ENV = 'test'
process.env.DEMO = 'true'
delete process.env.MONGODB_URI
const { initial, transaction, close } = await import('../src/server/store.ts')
const { dispatch, view } = await import('../src/server/service.ts')
test.after(async () => {
  await close()
  for (const k of ['DATA_DIR', 'NODE_ENV', 'DEMO', 'MONGODB_URI']) {
    if (saved[k] == null) delete process.env[k]
    else process.env[k] = saved[k]
  }
  rmSync(dir, { recursive: true, force: true })
})

const today = '2026-12-27'
const coach = { id: 'coach', role: 'trainer', name: 'Meera', active: true }
const other = { ...coach, id: 'coach2', name: 'Rishi' }
const owner = { id: 'owner', role: 'owner', name: 'Vikram' }
const desk = { id: 'desk', role: 'reception', name: 'Ravi' }
const visitor = (id = 'one') => ({ id: 'portal-' + id, role: 'member', memberId: id, name: id })
const context = (b: any, user: any = owner, time = '17:40', qr = ''): Ctx => ({ b, user, today, time, now: today + 'T' + time + ':00+05:30', qr, branches: [b] })
const run = (ctx: Ctx, op: string, fields: any = {}): any => trainingAction(ctx, 'training.' + op, fields)
function branch() {
  const b = emptyBranch('Atlas')
  b.staff.push(owner, desk, coach, other)
  for (const [index, id] of ['one', 'two', 'three'].entries()) {
    b.members.push({ id, name: 'Visitor ' + index, mobile: '988888888' + index, number: 'M000' + index, trainerId: coach.id, card: 'card-' + id })
    b.terms.push({ id: 'gym-' + id, type: 'Gym', memberId: id, start: today, end: addDays(today, 60), name: 'Quarterly' })
  }
  b.terms.push({ id: 'pack', type: 'PT', memberId: 'one', trainerId: coach.id, sessions: 12, start: today, end: addDays(today, 29) })
  return b
}
const lesson = { name: 'Yoga', day: today, time: '18:00', minutes: 45, room: 'A', capacity: 1, coachId: coach.id }
const slot = { memberId: 'one', termId: 'pack', day: today, minutes: 45, time: '09:00' }

test('S11: renewal uses the quote, starts after expiry, suppresses old reminders and scopes feedback', () => {
  const b = branch(), db = initial(), c = context(b, visitor(), '17:40', 'counter')
  db.branches.push(b)
  b.subscription = { status: 'trial', until: addDays(today, 14) }
  b.plans = [{ ...starterPlans[1], id: 'quarterly' }]
  b.members[1].reminders = true
  const originalEnd = b.terms[0].end
  dispatch(db, c, 'portal.reminders', { enabled: true })
  const portal = view(db, c).b
  assert.deepEqual(portal.members.map((x: any) => x.id), ['one'])
  assert(portal.jobs.length > 0 && portal.jobs.every((x: any) => x.memberId === 'one' && x.channel === 'phone'))
  const p = { planId: 'quarterly', total: 270000, method: 'Desk' }
  assert.throws(() => dispatch(db, c, 'portal.renew', { ...p, method: 'UPI' }), /unavailable/)
  dispatch(db, c, 'portal.renew', p)
  assert.throws(() => dispatch(db, c, 'portal.renew', p), /already/)
  assert.equal(b.bills.length, 0)
  b.plans[0].fee = 350000
  const order = b.renewals[0]
  dispatch(db, context(b), 'renew.review', { id: order.id, confirm: true, checked: true })
  assert.equal(b.terms.at(-1).start, addDays(originalEnd, 1))
  assert.equal(b.bills[0].joining, 0)
  assert.equal(due(b, b.bills[0]), 270000)
  assert.equal(b.payments.length, 0)
  assert(!view(db, c).b.jobs.some((x: any) => x.termId === b.terms[0].id))
  dispatch(db, c, 'portal.feedback', { rating: 1, note: 'More evening slots' })
  assert.equal(view(db, c).b.feedback.length, 0)
  assert.equal(view(db, context(b)).b.feedback[0].rating, 1)
})

test('S11/S17: visitor gets curated copies, never private workouts, drafts or measurements', () => {
  const db = initial(), b = branch()
  b.subscription = { status: 'active', until: addDays(today, 30) }
  db.branches.push(b)
  seedTraining(b, today)
  b.assignments[0].note = 'PRIVATE'
  b.charts[0].name = 'DRAFT'
  const publicView = view(db, context(b, { role: 'public' }, '17:40', 'fitness')).b
  assert.equal(publicView.publicCharts.length, 3)
  assert.doesNotMatch(JSON.stringify(publicView), /DRAFT|PRIVATE|assignments|measurements|mobile|memberId/)
  const memberView = view(db, context(b, visitor())).b
  assert.equal(memberView.assignments[0].note, 'PRIVATE')
  assert.equal(memberView.measurements.length, 4)
  assert.equal(view(db, context(b, visitor('two'))).b.measurements.length, 0)
})

test('S14: card, desk and authenticated gate share one open visit; re-entry counts one visitor and consumes no PT', () => {
  const b = branch(), c = context(b, desk)
  const first = run(c, 'checkin', { query: 'https://example.test/?q=card-one' })
  assert.equal(b.visits[0].source, 'Card')
  const gate = context(b, visitor(), '17:41', 'gate')
  assert.equal(run(gate, 'checkin').already, true)
  assert.equal(run(c, 'checkin', { query: '+91 9888888880' }).visitId, first.visitId)
  assert.equal(b.visits.length, 1)
  run(c, 'checkout', { id: first.visitId })
  assert.equal(run(gate, 'checkin').already, false)
  assert.equal(b.visits.length, 2)
  assert.equal(new Set(b.visits.map((v: any) => v.memberId)).size, 1)
  assert.equal(b.appointments.length, 0)
  assert.throws(() => run(gate, 'checkin', { memberId: 'two' }), /another member/)
  assert.throws(() => run(context(b, visitor(), '17:40', 'join'), 'checkin'), /Scan/)
  run(context(b), 'entryRules', { holdDues: false, selfCheckin: false })
  assert.throws(() => run(gate, 'checkin'), /Scan/)
})

test('S14: server rejects expired, frozen and held visits; corrections require reason and authorized access', () => {
  const b = branch(), c = context(b), p = { memberId: 'one' }, term = b.terms[0]
  term.end = addDays(today, -1)
  assert.throws(() => run(c, 'checkin', p), /Expired/)
  term.end = today
  term.frozenFrom = term.frozenUntil = today
  assert.throws(() => run(c, 'checkin', p), /frozen/)
  assert.throws(() => run(context(b, desk), 'checkin', { ...p, reason: 'override' }), /access/)
  delete term.frozenFrom
  b.bills.push({ id: 'bill', memberId: 'one', total: 100000 })
  b.settings.holdDues = true
  assert.throws(() => run(c, 'checkin', p), /hold/)
  b.settings.holdDues = false
  const visit = run(c, 'checkin', p)
  assert.equal(visit.warning, 'Outstanding balance')
  assert.throws(() => run(c, 'voidVisit', { id: visit.visitId }), /reason/i)
  run(c, 'correctVisit', { id: visit.visitId, date: today, time: '12:00', out: '12:45', reason: 'Desk correction' })
  assert.equal(b.visits[0].corrections[0].time, '17:40')
  run(c, 'voidVisit', { id: visit.visitId, reason: 'Wrong member' })
  run(c, 'backfill', { ...p, date: today, time: '09:00', out: '10:00', reason: 'Register reconciliation' })
  assert.deepEqual(b.visits.filter((v: any) => !v.void).map((v: any) => v.time), ['09:00'])
})

test('S14: reject coach and room overlaps, promote eligible waitlist entry and link attendance to existing visit', () => {
  const b = branch(), c = context(b)
  const { classId } = run(c, 'scheduleClass', { ...lesson, weeks: 3 })
  assert.deepEqual(b.classes.map((x: any) => x.day), [today, addDays(today, 7), addDays(today, 14)])
  assert.throws(() => run(c, 'scheduleClass', { ...lesson, time: '18:20', room: 'B' }), /already/)
  assert.throws(() => run(c, 'scheduleClass', { ...lesson, time: '18:20', coachId: other.id }), /already/)
  assert.throws(() => run(c, 'schedulePT', { ...slot, time: '18:30' }), /already/)
  assert.equal(run(context(b, visitor()), 'book', { classId }).status, 'booked')
  assert.equal(run(c, 'book', { classId, memberId: 'two' }).status, 'waiting')
  assert.equal(run(c, 'book', { classId, memberId: 'three' }).status, 'waiting')
  b.members[1].left = today
  run(context(b, visitor()), 'cancelBooking', { classId })
  assert.equal(b.reservations[2].status, 'booked')
  assert.equal(b.notices[0].memberId, 'three')
  const { visitId } = run(c, 'checkin', { memberId: 'three' })
  assert.equal(run(c, 'attend', { memberId: 'three', classId }).visitId, visitId)
  assert.equal(b.visits.length, 1)
  assert.throws(() => run(context(b, visitor()), 'cancelClass', { classId, reason: 'test' }), /staff only/)
  assert.throws(() => run(context(b, { ...desk, permissions: ['classes', 'classes.read'] }), 'scheduleClass', lesson), /access/)
})

test('S16: 2/12 used, retry stays at 10 left, audited correction restores 11 and transfer revokes access', () => {
  const b = branch(), c = context(b, coach), early = context(b, coach, '08:00')
  const a = run(early, 'schedulePT', slot)
  const d = run(early, 'schedulePT', { ...slot, time: '10:00' })
  const e = run(early, 'schedulePT', { ...slot, time: '11:00' })
  assert.equal(run(c, 'completePT', a).remaining, 11)
  assert.equal(run(c, 'completePT', d).remaining, 10)
  assert.equal(run(c, 'completePT', d).remaining, 10)
  assert.throws(() => run(c, 'reversePT', { ...d, reason: 'Wrong appointment' }), /access/)
  assert.equal(run(context(b), 'reversePT', { ...d, reason: 'Wrong appointment' }).remaining, 11)
  run(context(b), 'transfer', { trainerId: other.id, memberIds: ['one'] })
  assert.equal(b.appointments[0].trainerId, coach.id)
  assert.equal(b.appointments[2].trainerId, other.id)
  assert.throws(() => run(c, 'completePT', e), /assigned clients/)
  assert.throws(() => run(c, 'measurement', { memberId: 'one', day: today, weight: 82.8 }), /assigned clients/)
  assert.throws(() => run(context(b), 'transfer', { trainerId: '', memberIds: ['one'] }), /Cancel scheduled/)
  assert.equal(run(context(b, other), 'completePT', e).remaining, 10)
})

test('S14/S16: competing transactions on the final seat and final PT credit have one business effect', async () => {
    const b = branch()
    const { classId } = run(context(b), 'scheduleClass', lesson)
    b.terms.at(-1).sessions = 1
    const { id } = run(context(b, coach, '08:00'), 'schedulePT', slot)
    await transaction(db => db.branches.push(b))
    const seats = await Promise.all(['one', 'two'].map(key => transaction(db => run(context(db.branches[0], visitor(key)), 'book', { classId }))))
    assert.deepEqual(seats.map(r => r.status).sort(), ['booked', 'waiting'])
    const saves = await Promise.all([1, 2].map(() => transaction(db => run(context(db.branches[0], coach), 'completePT', { id }))))
    assert.deepEqual(saves.map(r => r.remaining), [0, 0])
    const savedBranch = await transaction(db => db.branches[0], true)
    assert.equal(savedBranch.appointments.filter((r: any) => r.status === 'completed').length, 1)
    assert.throws(() => run(context(savedBranch, coach), 'schedulePT', { ...slot, time: '19:30' }), /credits/)
})

test('S17: approved public chart and personalized assignment remain separate across edits; member completion is private and once daily', () => {
  const b = branch(), c = context(b, coach)
  const template = { type: 'Workout', name: 'Foundations', sections: [{ title: 'Day 1', lines: 'Squat · 3 × 8' }, { title: '', lines: '' }] }
  const { id } = run(c, 'saveChart', template)
  assert.throws(() => run(c, 'publishChart', { id, publish: true }), /access/)
  run(context(b), 'publishChart', { id, publish: true })
  const assignment = run(c, 'assignChart', { id, memberId: 'one', start: today, end: addDays(today, 6), note: 'Private note', sections: [{ title: 'Day 1', lines: 'Client-only variation' }] })
  run(c, 'saveChart', { id, ...template, name: 'Draft changes' })
  assert.equal(b.publicCharts[0].sections.length, 1)
  assert.doesNotMatch(JSON.stringify(b.publicCharts), /Private|Client-only|Draft changes|memberId/)
  assert.equal(b.assignments[0].name, 'Foundations')
  assert.throws(() => run(context(b, visitor('two')), 'finishWorkout', assignment), /account/)
  assert.throws(() => run(context(b, { role: 'public' }), 'assignChart', { id }), /access/)
  run(context(b, visitor()), 'finishWorkout', { ...assignment, note: 'All done' })
  run(context(b, visitor()), 'finishWorkout', assignment)
  assert.deepEqual(b.assignments[0].log, [{ day: today, note: 'All done' }])
  run(c, 'assignChart', { id, memberId: 'one', start: addDays(today, 2), end: addDays(today, 10) })
  assert.equal(b.assignments[0].end, addDays(today, 1))
  assert.equal(b.assignments[0].previousEnd, addDays(today, 6))
})

test('S17: four dated readings show −3.6 kg; range, ownership and correction safeguards apply', () => {
  const b = branch()
  seedTraining(b, today)
  assert.equal(b.visits.length, 0)
  assert.equal(b.payments.length, 0)
  assert.equal((b.measurements.at(-1).weight - b.measurements[0].weight).toFixed(1), '-3.6')
  const reading = b.measurements[3], c = context(b, coach)
  assert.throws(() => run(c, 'measurement', { ...reading, weight: -2 }), /weight/)
  assert.throws(() => run(c, 'measurement', { ...reading, memberId: 'two', reason: 'misfiled' }), /Incorrect client/)
  assert.throws(() => run(context(b, visitor()), 'measurement', reading), /access/)
  run(c, 'measurement', { ...reading, weight: 82.5, reason: 'Scale corrected' })
  assert.equal(b.measurementHistory[0].weight, 82.8)
  assert.equal(b.measurements[3].weight, 82.5)
})
