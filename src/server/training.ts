import { id, assert, addDays, current, due, can, requireAccess, date, type Ctx } from './core.ts'

type Row = Record<string, any>

function find(rows: Row[], key: unknown, label: string) {
  const row = rows.find(x => x.id === key)
  assert(row, label + ' not found in this branch.', 404)
  return row!
}

function line(value: unknown, label: string, limit = 100) {
  const text = typeof value === 'string' ? value.trim() : ''
  assert(text && text.length <= limit, label + ' is required (up to ' + limit + ' characters).')
  return text
}

function optional(value: unknown, limit = 600) {
  return value ? line(value, 'Text', limit) : ''
}

function integer(value: unknown, min: number, max: number, label: string) {
  const n = Number(value)
  assert(value !== '' && value != null && Number.isInteger(n) && min <= n && n <= max, label + ' must be between ' + min + ' and ' + max + '.')
  return n
}

function clock(value: string) {
  assert(typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value), 'Choose a valid time.')
  return value
}

function minutes(time: string) {
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3))
}

const isPast = (ctx: Ctx, day: string, time: string) => day + time < ctx.today + ctx.time
const isFuture = (ctx: Ctx, day: string, time: string) => day + time > ctx.today + ctx.time

function trainer(b: any, key: string) {
  const coach = find(b.staff, key, 'Trainer')
  assert(coach.active !== false && coach.role === 'trainer', 'Select an active trainer.')
  return coach
}

function member(ctx: Ctx, key?: string) {
  if (ctx.user.role === 'member') {
    assert(!key || key === ctx.user.memberId, 'This account cannot act for another member.', 403)
    key = ctx.user.memberId
  }
  return find(ctx.b.members, key, 'Member')
}

function client(ctx: Ctx, key: string) {
  const m = member(ctx, key)
  if (ctx.user.role === 'trainer' || !can(ctx.user, 'members'))
    assert(m.trainerId === ctx.user.id, 'Only assigned clients can be changed.', 403)
  return m
}

function isFrozen(term: Row, day: string) {
  return (term.frozenFrom && term.frozenFrom <= day && day <= term.frozenUntil) ||
    term.freezes?.some((f: Row) => (f.start || f.from) <= day && day <= (f.end || f.until))
}

function access(b: any, m: Row, day: string) {
  const term = current(b, m.id, day)
  const owed = b.bills.some((bill: Row) => bill.memberId === m.id && due(b, bill) > 0)
  let error = ''
  if (m.left && m.left <= day) error = 'Member has left. Reactivate the member first.'
  else if (!term) error = b.terms.some((x: Row) => x.memberId === m.id && x.type === 'Gym' && x.end < day)
    ? 'Expired. Renew the gym plan before entry.' : 'No valid gym plan for this date.'
  else if (isFrozen(term, day)) error = 'Membership frozen. Resume the plan before entry.'
  else if (owed && b.settings.holdDues) error = 'Entry on hold. Please contact reception.'
  return { term, owed, error }
}

function checkIn(ctx: Ctx, p: Row, source: string) {
  const { b, user, today, time } = ctx
  const self = user.role === 'member'
  if (self) {
    assert(['gate', 'counter'].includes(ctx.qr) && b.settings.selfCheckin !== false, 'Scan the active gate or counter code, or ask reception.', 403)
    assert(!p.reason, 'Only a manager may override access.', 403)
  } else requireAccess(ctx, 'checkin.edit')

  let key = p.memberId
  if (!self && p.query) {
    const input = line(p.query, 'Member number or mobile', 1000)
    const digits = input.replace(/\D/g, '')
    const mobile = /^(?:91)?\d{10}$/.test(digits) && /^[+()\d -]+$/.test(input) ? digits.slice(-10) : null
    let token = input
    try {
      const url = new URL(input)
      token = url.searchParams.get('q') || url.searchParams.get('token') || url.pathname.split('/').pop() || input
    } catch { /* A typed membership number or card token is also valid. */ }
    const match = b.members.filter((m: Row) => m.number.toLowerCase() === input.toLowerCase() || m.mobile === mobile || m.card === token)
    assert(match.length === 1, match.length ? 'Shared phone. Enter the member number.' : 'No match. Enter the full member number or mobile.', 404)
    key = match[0].id
    if (match[0].card === token) source = 'Card'
  }
  const m = member(ctx, key)
  const backfill = source === 'Backfill'
  const day = backfill ? date(p.date) : today
  const at = backfill ? clock(p.time) : time
  if (backfill || p.reason) {
    requireAccess(ctx, 'settings.edit')
    line(p.reason, 'Reason', 300)
  }
  assert(!isFuture(ctx, day, at), 'A visit cannot start in the future.')
  const active = b.visits.find((v: Row) => v.memberId === m.id && !v.void && !v.out)
  const decision = access(b, m, day)
  const result = { memberId: m.id, name: m.name, number: m.number, plan: decision.term?.name || 'Manual entry', ...(!self && { warning: decision.owed ? 'Outstanding balance' : '' }) }
  if (active && !backfill) return { ...result, visitId: active.id, time: active.time, already: true }
  assert(!decision.error || p.reason, decision.error, 409)
  const out = backfill ? clock(p.out) : ''
  if (backfill) assert(out >= at && !isFuture(ctx, day, out), 'Enter a valid check-out on the same day.')
  assert(!b.visits.some((v: Row) => !v.void && v.memberId === m.id && v.date === day && v.time < (out || '24:00') && (v.out || '24:00') > at), 'This visit overlaps an existing visit.', 409)
  const visit = {
    id: id(), memberId: m.id, date: day, time: at, out, void: false, source: self ? 'QR' : source,
    actorId: user.id, actor: self ? 'Self' : user.name, termId: decision.term?.id, plan: result.plan,
    reason: optional(p.reason, 300), override: !!decision.error
  }
  b.visits.push(visit)
  return { ...result, time: at, visitId: visit.id, already: false }
}

function checkSlot(b: any, slot: Row, excluding?: string) {
  const start = minutes(slot.time), end = start + slot.minutes
  assert(end <= 1440, 'Finish this booking before midnight.')
  const overlaps = (s: Row) => s.id !== excluding && s.day === slot.day && minutes(s.time) < end && minutes(s.time) + s.minutes > start
  const coachId = slot.coachId || slot.trainerId
  assert(!b.classes.some((s: Row) => !s.cancelled && overlaps(s) && (s.coachId === coachId || (slot.room && s.room.toLowerCase() === slot.room.toLowerCase()))), 'The trainer or room already has a class at this time.', 409)
  assert(!b.appointments.some((s: Row) => ['scheduled', 'completed'].includes(s.status) && overlaps(s) && (s.trainerId === coachId || (slot.memberId && s.memberId === slot.memberId))), 'The trainer or client has a PT session at this time.', 409)
}

function notice(ctx: Ctx, memberId: string, message: string) {
  ;(ctx.b.notices ||= []).push({ id: id(), memberId, date: ctx.today, time: ctx.time, message })
}

function eligible(b: any, m: Row, slot: Row) {
  return (!m.left || m.left > slot.day) && (slot.eligibility === 'Anyone' || !access(b, m, slot.day).error)
}

function seats(b: any, slot: Row) {
  slot.taken = b.reservations.filter((r: Row) => r.classId === slot.id && ['booked', 'attended'].includes(r.status)).length
  slot.waiting = b.reservations.filter((r: Row) => r.classId === slot.id && r.status === 'waiting').length
}

function classAction(ctx: Ctx, action: string, p: Row) {
  const { b, user } = ctx
  const self = user.role === 'member'
  if (self) assert(['book', 'cancelBooking'].includes(action), 'This action is staff only.', 403)
  else requireAccess(ctx, 'classes.edit')
  if (action === 'scheduleClass') {
    const day = date(p.day), time = clock(p.time)
    assert(!isPast(ctx, day, time), 'Schedule a class for now or later.')
    const coach = trainer(b, p.coachId)
    const template = {
      name: line(p.name, 'Class name'), coachId: coach.id, coach: coach.name, time,
      room: line(p.room, 'Room'), capacity: integer(p.capacity, 1, 500, 'Capacity'),
      minutes: integer(p.minutes, 5, 360, 'Duration'), cancelHours: integer(p.cancelHours ?? 0, 0, 168, 'Cancellation window'),
      eligibility: p.eligibility === 'Anyone' ? 'Anyone' : 'Active', taken: 0, waiting: 0, seriesId: id()
    }
    const count = integer(p.weeks ?? 1, 1, 26, 'Weeks')
    const rows = Array.from({ length: count }, (_, i) => ({ ...template, id: id(), day: addDays(day, i * 7), date: addDays(day, i * 7) }))
    for (const row of rows) checkSlot(b, row)
    b.classes.push(...rows)
    return { classId: rows[0].id, count }
  }
  const slot = find(b.classes, p.classId, 'Class')
  assert(!slot.cancelled, 'This class was cancelled.', 409)
  const roster = b.reservations.filter((r: Row) => r.classId === slot.id && r.status !== 'cancelled')
  if (action === 'cancelClass') {
    const reason = line(p.reason, 'Cancellation reason', 300)
    assert(!roster.some((r: Row) => r.status === 'attended'), 'A class with attendance cannot be cancelled.', 409)
    slot.cancelled = ctx.now
    slot.reason = reason
    for (const r of roster) {
      r.status = 'cancelled'
      notice(ctx, r.memberId, slot.name + ' on ' + slot.day + ' at ' + slot.time + ' was cancelled: ' + reason)
    }
    seats(b, slot)
    return { cancelled: true }
  }
  const m = member(ctx, p.memberId)
  const booking = roster.find((r: Row) => r.memberId === m.id)
  if (action === 'book') {
    if (booking) return { status: booking.status, reservationId: booking.id }
    assert(eligible(b, m, slot), 'This member is not eligible on the class date.', 409)
    assert(slot.day > ctx.today || (slot.day === ctx.today && minutes(slot.time) + slot.minutes > minutes(ctx.time)), 'This class has ended.', 409)
    seats(b, slot)
    const status = slot.taken < slot.capacity ? 'booked' : 'waiting'
    const reservationId = id()
    b.reservations.push({ id: reservationId, classId: slot.id, memberId: m.id, status, created: ctx.now })
    seats(b, slot)
    return { status, reservationId }
  }
  assert(booking && booking.status !== 'attended', 'No open booking to change.', 409)
  if (action === 'attend') {
    assert(booking.status === 'booked' && slot.day === ctx.today, 'Only booked members of today’s class can be marked present.', 409)
    const { visitId } = checkIn(ctx, { memberId: m.id }, 'Class')
    Object.assign(booking, { status: 'attended', visitId, attended: ctx.now })
    return { visitId }
  }
  if (self && booking.status === 'booked') {
    const remaining = (Date.parse(slot.day) - Date.parse(ctx.today)) / 60000 + minutes(slot.time) - minutes(ctx.time)
    assert(remaining >= slot.cancelHours * 60, 'The cancellation window has closed. Contact reception.', 409)
  }
  booking.status = 'cancelled'
  booking.cancelled = ctx.now
  seats(b, slot)
  if (slot.taken < slot.capacity && !isPast(ctx, slot.day, slot.time)) {
    for (const r of roster) {
      if (r.status !== 'waiting') continue
      const candidate = b.members.find((x: Row) => x.id === r.memberId)
      if (candidate && eligible(b, candidate, slot)) {
        r.status = 'booked'
        notice(ctx, r.memberId, 'A spot opened up! You’re booked for ' + slot.name + ' on ' + slot.day + ' at ' + slot.time + '.')
        seats(b, slot)
        break
      }
    }
  }
  return { cancelled: true }
}

function validPack(pack: Row, m: Row, day: string) {
  assert(pack.type === 'PT' && pack.memberId === m.id && pack.start <= day && day <= pack.end &&
    (!pack.cancelled || pack.cancelled > day) && (!m.left || m.left > day), 'No active PT pack on that date.', 409)
  assert(!isFrozen(pack, day), 'PT pack frozen for that date.', 409)
}

function sessionAction(ctx: Ctx, action: string, p: Row) {
  const { b, user } = ctx
  requireAccess(ctx, 'clients.edit')
  const existing = p.id ? find(b.appointments, p.id, 'Appointment') : null
  const m = client(ctx, existing?.memberId || p.memberId)
  if (existing && user.role === 'trainer') assert(existing.trainerId === user.id, 'This session belongs to another trainer.', 403)
  const pack = find(b.terms, existing?.termId || p.termId, 'PT pack')
  assert(pack.type === 'PT' && pack.memberId === m.id, 'Incorrect PT pack.', 409)
  const count = (status: string) => b.appointments.filter((s: Row) => s.termId === pack.id && s.status === status).length
  if (action === 'schedulePT') {
    const coach = trainer(b, m.trainerId)
    const day = date(p.day), time = clock(p.time)
    assert(!isPast(ctx, day, time), 'Select now or a future time.')
    validPack(pack, m, day)
    if (existing) assert(existing.status === 'scheduled', 'Only scheduled sessions may be moved.', 409)
    else assert(count('completed') + count('scheduled') < pack.sessions, 'All PT credits are used or reserved.', 409)
    const slot = {
      id: existing?.id || id(), termId: pack.id, memberId: m.id, trainerId: coach.id, coach: coach.name,
      day, time, minutes: integer(p.minutes, 5, 240, 'Duration'), status: 'scheduled', note: optional(p.note)
    }
    checkSlot(b, slot, existing?.id)
    if (existing) Object.assign(existing, slot)
    else b.appointments.push(slot)
    return { id: slot.id }
  }
  assert(existing, 'Select a scheduled session.')
  if (action === 'reversePT') {
    requireAccess(ctx, 'reverse')
    assert(existing!.status === 'completed', 'Only a completed session can be corrected.', 409)
    Object.assign(existing!, { status: 'reversed', reason: line(p.reason, 'Correction reason', 300), reversedBy: user.id, reversed: ctx.now })
  } else if (action === 'cancelPT') {
    assert(existing!.status === 'scheduled', 'Only a scheduled session can be cancelled.', 409)
    Object.assign(existing!, { status: 'cancelled', reason: line(p.reason, 'Cancellation reason', 300) })
  } else if (existing!.status !== 'completed') {
    assert(existing!.status === 'scheduled', 'This appointment is closed.', 409)
    assert(existing!.trainerId === m.trainerId, 'Transfer the appointment to the current trainer.', 409)
    assert(existing!.day === ctx.today && !isFuture(ctx, existing!.day, existing!.time), 'Complete the session on its scheduled day, after it starts.')
    validPack(pack, m, ctx.today)
    assert(count('completed') < pack.sessions, 'No PT credits left.', 409)
    Object.assign(existing!, { status: 'completed', completed: ctx.now, completedTime: ctx.time, note: optional(p.note) || existing!.note })
  }
  return { id: existing!.id, remaining: pack.sessions - count('completed') }
}

function chartSections(value: unknown) {
  assert(Array.isArray(value) && value.length <= 30, 'Use up to 30 sections.')
  return (value as Row[]).map(s => ({ title: optional(s.title, 80), lines: optional(s.lines, 2500) }))
}

function publishable(sections: Row[]) {
  const rows = sections.filter(s => s.title && s.lines)
  assert(rows.length, 'Add a heading and at least one line before sharing.')
  return rows.map(s => ({ title: s.title, lines: s.lines }))
}

function chartAction(ctx: Ctx, action: string, p: Row) {
  const { b, user } = ctx
  if (action === 'finishWorkout') {
    assert(user.role === 'member', 'Only members can record workout completion.', 403)
    const assignment = find(b.assignments, p.id, 'Workout')
    assert(assignment.memberId === user.memberId && assignment.type === 'Workout' && !assignment.withdrawn &&
      assignment.start <= ctx.today && assignment.end >= ctx.today, 'Not an active workout for this account.', 403)
    const log = assignment.log ||= []
    if (!log.some((r: Row) => r.day === ctx.today)) log.push({ day: ctx.today, note: optional(p.note) })
    return { done: true }
  }
  requireAccess(ctx, 'charts.edit')
  if (action === 'withdrawChart') {
    const assignment = find(b.assignments, p.id, 'Assignment')
    client(ctx, assignment.memberId)
    assert(!assignment.withdrawn, 'This assignment is already closed.', 409)
    assignment.withdrawn = ctx.today
    assignment.withdrawnBy = user.id
    return { id: assignment.id }
  }
  const chart = p.id ? find(b.charts, p.id, 'Chart') : null
  if (chart && (user.role === 'trainer' || !can(user, 'settings'))) assert(chart.authorId === user.id, 'Only your own charts can be edited.', 403)
  if (action === 'saveChart') {
    assert(['Workout', 'Diet', 'Tip'].includes(p.type), 'Choose a chart type.')
    const row = {
      id: chart?.id || id(), authorId: chart?.authorId || user.id, name: line(p.name, 'Chart name'),
      sections: chartSections(p.sections), type: p.type, updated: ctx.today, version: (chart?.version || 0) + 1
    }
    if (!chart) b.charts.push(row)
    else Object.assign(chart, row)
    return { id: row.id }
  }
  assert(chart, 'Select a saved chart.')
  if (action === 'archiveChart') {
    chart!.archived = !chart!.archived
    return { archived: chart!.archived }
  }
  assert(!chart!.archived, 'Restore this chart first.')
  const { id: chartId, name, type, version } = chart!
  if (action === 'publishChart') {
    requireAccess(ctx, 'settings.edit')
    b.publicCharts = (b.publicCharts || []).filter((x: Row) => x.id !== chartId)
    if (p.publish) b.publicCharts.push({ id: chartId, name, type, sections: publishable(chart!.sections), version })
    return { published: !!p.publish }
  }
  const m = client(ctx, p.memberId)
  assert(type !== 'Tip', 'Health tips are for Fitness Corner only.')
  const start = date(p.start), end = date(p.end)
  assert(end >= start, 'The end date cannot precede the start date.')
  const sections = publishable(chartSections(p.sections || chart!.sections))
  for (const old of b.assignments.filter((a: Row) => a.memberId === m.id && a.type === type && !a.withdrawn && a.start <= end && start <= a.end)) {
    old.previousEnd = old.end
    old.replacedBy = user.id
    if (old.start >= start) old.withdrawn = ctx.today
    else old.end = addDays(start, -1)
  }
  const assignment = {
    id: id(), chartId, version, name, type, sections, start, end, note: optional(p.note), memberId: m.id,
    authorId: user.id, author: user.name, assigned: ctx.today, log: []
  }
  b.assignments.push(assignment)
  return { id: assignment.id }
}

/** The admission/renewal caller already authorized the sale; assignment edits use members.edit below. */
export function transferTrainer(ctx: Ctx, m: Row, trainerId: string) {
  const { b, user } = ctx
  const coach = trainerId ? trainer(b, trainerId) : null
  if ((m.trainerId || '') === (coach?.id || '')) return
  const upcoming = b.appointments.filter((s: Row) => s.memberId === m.id && s.status === 'scheduled')
  assert(coach || !upcoming.length, 'Cancel scheduled PT before removing the trainer.', 409)
  for (const slot of upcoming) {
    checkSlot(b, { ...slot, trainerId: coach!.id }, slot.id)
    Object.assign(slot, { trainerId: coach!.id, coach: coach!.name })
  }
  ;(b.trainerAssignments ||= []).push({ id: id(), memberId: m.id, from: m.trainerId || '', to: coach?.id || '', at: ctx.now, by: user.id })
  m.trainerId = coach?.id || ''
  for (const term of b.terms.filter((t: Row) => t.type === 'PT' && t.memberId === m.id && t.end >= ctx.today)) term.trainerId = m.trainerId
}

export function trainingAction(ctx: Ctx, action: string, p: any) {
  if (!action.startsWith('training.')) return
  const { b, user } = ctx
  const op = action.slice('training.'.length)
  if (op === 'checkin' || op === 'backfill') {
    if (op === 'backfill') requireAccess(ctx, 'settings.edit')
    return checkIn(ctx, p, op === 'backfill' ? 'Backfill' : 'Desk')
  }
  if (op === 'entryRules') {
    requireAccess(ctx, 'settings.edit')
    assert(typeof p.selfCheckin === 'boolean' && typeof p.holdDues === 'boolean', 'Choose both access rules.')
    Object.assign(b.settings, { selfCheckin: p.selfCheckin, holdDues: p.holdDues })
    return { saved: true }
  }
  if (['checkout', 'correctVisit', 'voidVisit'].includes(op)) {
    requireAccess(ctx, 'checkin.edit')
    const v = find(b.visits, p.id, 'Visit')
    assert(!v.void, 'This visit is void.', 409)
    if (op === 'checkout') {
      assert(!v.out, 'Already checked out.', 409)
      v.out = ctx.time
      v.outDate = ctx.today
      v.checkedOutBy = user.id
    } else {
      requireAccess(ctx, 'settings.edit')
      const reason = line(p.reason, 'Correction reason', 300)
      const before = { date: v.date, time: v.time, out: v.out, actorId: user.id, reason, at: ctx.now }
      if (op === 'voidVisit') {
        v.void = true
        for (const r of b.reservations.filter((x: Row) => x.visitId === v.id)) {
          r.status = 'booked'
          delete r.visitId
          delete r.attended
        }
      } else {
        const day = date(p.date), time = clock(p.time), out = p.out ? clock(p.out) : ''
        assert(!isFuture(ctx, day, time) && (!out || (out >= time && !isFuture(ctx, day, out))), 'Check the visit start and finish.')
        assert(!b.visits.some((x: Row) => x.id !== v.id && x.memberId === v.memberId && !x.void && ((!out && !x.out) || (x.date === day && x.time < (out || '24:00') && (x.out || '24:00') > time))), 'Overlapping or duplicate open visit.', 409)
        assert(!b.reservations.some((x: Row) => x.visitId === v.id) || day === v.date, 'A class visit must stay on its class date.')
        Object.assign(v, { date: day, time, out, outDate: out ? day : '' })
      }
      ;(v.corrections ||= []).push(before)
    }
    return { visitId: v.id }
  }
  if (['scheduleClass', 'cancelClass', 'book', 'cancelBooking', 'attend'].includes(op)) return classAction(ctx, op, p)
  if (['schedulePT', 'completePT', 'cancelPT', 'reversePT'].includes(op)) return sessionAction(ctx, op, p)
  if (['saveChart', 'publishChart', 'archiveChart', 'assignChart', 'withdrawChart', 'finishWorkout'].includes(op)) return chartAction(ctx, op, p)
  if (op === 'transfer') {
    requireAccess(ctx, 'members.edit')
    requireAccess(ctx, 'clients.edit')
    assert(user.role !== 'trainer', 'Only management may transfer clients.', 403)
    assert(Array.isArray(p.memberIds) && p.memberIds.length && p.memberIds.length <= 5000, 'Select members first.')
    const selected = [...new Set<string>(p.memberIds)].map(key => member(ctx, key))
    for (const m of selected) transferTrainer(ctx, m, p.trainerId)
    return { count: selected.length }
  }
  if (op === 'measurement') {
    requireAccess(ctx, 'clients.edit')
    const m = client(ctx, p.memberId)
    const day = date(p.day)
    assert(day <= ctx.today, 'A reading cannot be in the future.')
    const values: Row = {}
    for (const field of ['weight', 'fat', 'chest', 'waist', 'hips', 'biceps', 'thigh']) {
      if (p[field] == null || p[field] === '') continue
      const n = Number(p[field])
      const high = field === 'weight' ? 650 : field === 'fat' ? 80 : 150
      assert(Number.isFinite(n) && n > 0 && n <= high, 'Check the ' + field + ' reading and units.')
      values[field] = n
    }
    assert(Object.keys(values).length > 0, 'Enter at least one measurement.')
    const old = p.id ? find(b.measurements, p.id, 'Reading') : null
    if (old) assert(old.memberId === m.id, 'Incorrect client.', 403)
    assert(!b.measurements.some((r: Row) => r.id !== p.id && r.memberId === m.id && r.day === day), 'Edit the existing reading for this date.', 409)
    const row = { id: old?.id || id(), memberId: m.id, day, ...values, authorId: user.id, at: ctx.now }
    if (old) {
      const reason = line(p.reason, 'Correction reason', 300)
      ;(b.measurementHistory ||= []).push({ ...old, reason, corrected: ctx.now, by: user.id })
      b.measurements[b.measurements.indexOf(old)] = row
    } else b.measurements.push(row)
    return { id: row.id }
  }
}

/** Synthetic records only. A newly registered gym starts without these. */
export function seedTraining(b: any, today: string) {
  const coach = b.staff.find((s: Row) => s.role === 'trainer')
  const m = b.members[0]
  if (!m || !coach || b.charts.length) return
  const charts = [
    { type: 'Workout', name: 'Full-body foundations', sections: [
      { title: 'Day 1 · Lower body', lines: 'Bodyweight squat · 3 × 10\nReverse lunge · 2 × 8 each side\nGlute bridge · 3 × 12' },
      { title: 'Day 2 · Upper body', lines: 'Incline push-up · 3 × 8\nDumbbell row · 3 × 10 each side\nPlank · 3 × 20 sec' }
    ] },
    { type: 'Diet', name: 'Vegetarian Indian plate', sections: [
      { title: 'Breakfast', lines: 'Vegetable poha with peanuts\nPlain curd and seasonal fruit' },
      { title: 'Lunch', lines: 'Dal, rice, cucumber salad and sabzi' },
      { title: 'Dinner', lines: 'Paneer bhurji, roti and greens' }
    ] },
    { type: 'Tip', name: 'Before you lift', sections: [{ title: 'Start light', lines: 'Allow five to ten minutes to warm up. Practise each movement without added weight before increasing the load.' }] }
  ]
  for (const item of charts) {
    const chart = { ...item, id: id(), authorId: coach.id, updated: today, version: 1 }
    b.charts.push(chart)
    ;(b.publicCharts ||= []).push({ ...structuredClone(item), id: chart.id, version: 1 })
    if (item.type !== 'Tip') b.assignments.push({ ...structuredClone(item), id: id(), chartId: chart.id, memberId: m.id, author: coach.name, authorId: coach.id, version: 1, start: addDays(today, -5), end: addDays(today, 25), assigned: today, log: [] })
  }
  m.trainerId ||= coach.id
  for (const [i, weight] of [86.4, 85.4, 84.1, 82.8].entries())
    b.measurements.push({ id: id(), memberId: m.id, day: addDays(today, (i - 3) * 7), weight, authorId: coach.id })
  for (const [i, kind] of ['Morning yoga', 'Zumba', 'Strength circuit'].entries()) {
    const day = addDays(today, i === 2 ? 1 : 0)
    b.classes.push({ id: id(), name: kind, day, date: day, time: ['07:00', '18:30', '10:00'][i], minutes: 45, room: 'Studio A', coachId: coach.id, coach: coach.name, eligibility: 'Active', cancelHours: 2, capacity: 12, taken: 0, waiting: 0 })
  }
  const pack = b.terms.find((t: Row) => t.type === 'PT' && t.start <= today && today <= t.end && t.sessions)
  if (pack) {
    const holder = find(b.members, pack.memberId, 'Demo PT member')
    holder.trainerId ||= coach.id
    const assigned = b.staff.find((s: Row) => s.id === holder.trainerId)
    if (assigned) b.appointments.push({ id: id(), termId: pack.id, memberId: holder.id, trainerId: assigned.id, coach: assigned.name, day: today, time: '08:30', minutes: 45, status: 'scheduled' })
  }
}
