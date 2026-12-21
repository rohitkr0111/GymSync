import { id, assert, addDays, diff, current, due, phone, can, requireAccess, date, type Ctx } from './core.ts'
import { admit } from './ledger.ts'

const clean = (value: unknown, max = 200, required = false) => {
  const s = String(value ?? '').trim()
  assert(!required || s, 'Complete all required fields.')
  assert(s.length <= max, 'One of the fields is longer than ' + max + ' characters.')
  return s
}
const integer = (value: unknown, min: number, max: number) => {
  const n = Number(value)
  assert(Number.isSafeInteger(n) && n >= min && n <= max, 'Enter a whole number from ' + min + ' to ' + max + '.')
  return n
}
function choice(value: string, values: string[]) {
  assert(values.includes(value), 'Choose an available option.')
  return value
}
function time(value: string) {
  assert(/^([01]\d|2[0-3]):[0-5]\d$/.test(value), 'Enter a valid time.')
  return value
}
function appointment(value: string) {
  if (!value) return ''
  const [day, at] = String(value).split('T')
  return date(day) + 'T' + time(at)
}
function lookup(rows: any[], key: string) {
  const row = rows.find(x => x.id === key)
  assert(row, 'That record is not available in this branch.', 404)
  return row
}
function authorize(ctx: Ctx, key: string) {
  requireAccess(ctx, key)
  requireAccess(ctx, key + '.edit')
}
function log(ctx: Ctx, row: any, text: string) {
  ;(row.events ||= []).push({ date: ctx.today, time: ctx.time, actor: ctx.user.name, text })
}

export function activeOffer(b: any, today: string) {
  const o = b.settings.offer
  return o?.active && (!o.from || today >= o.from) && (!o.until || today <= o.until) ? o : null
}
export function renewalDiscount(b: any, memberId: string, plan: any, today: string) {
  const term = current(b, memberId, today, plan.type)
  const offer = activeOffer(b, today)
  return term && term.type === 'Gym' && diff(term.end, today) <= (b.settings.renewalDays ?? 7)
    ? Math.round(plan.fee * (offer?.discount || 0) / 100) : 0
}
export function applyReferral(ctx: Ctx, member: any) {
  const { b, today } = ctx
  const offer = activeOffer(b, today)
  if (!offer?.referralEnabled || !offer.referralDays || !member.referrerId || member.reward || member.referrerId === member.id) return
  const referrer = b.members.find((x: any) => x.id === member.referrerId)
  if (!referrer || referrer.left || member.left) return
  const own = b.terms.filter((t: any) => t.type === 'Gym' && t.memberId === member.id)
  const original = own[0]
  const bill = b.bills.find((x: any) => x.id === original?.billId)
  if (own.length !== 1 || original.cancelled || !bill || bill.discount || !bill.total || due(b, bill) === bill.total) return
  const partner = current(b, referrer.id, today)
  if (!partner || partner.cancelled) return
  const targets: any[] = []
  for (const t of [original, partner]) {
    // Append to the last consecutive term; extending an earlier one would cause overlaps.
    const later = b.terms.filter((s: any) => s.type === 'Gym' && s.memberId === t.memberId && s.start > t.end && !s.cancelled)
      .sort((a: any, c: any) => a.start.localeCompare(c.start))
    let target = t
    for (const next of later) {
      if (next.start !== addDays(target.end, 1)) break
      target = next
    }
    if (later.some((s: any) => s.start > target.end && s.start <= addDays(target.end, offer.referralDays))) return
    targets.push(target)
  }
  const reward = { id: id(), date: today, days: offer.referralDays, referrerId: referrer.id, memberId: member.id }
  for (const target of targets) {
    target.end = addDays(target.end, offer.referralDays)
    ;(target.rewards ||= []).push(reward)
  }
  member.reward = reward
}

export function parseOffsets(value: string) {
  const parts = String(value).split(',').map(v => v.trim())
  assert(parts.length <= 24 && parts.every(v => /^\d{1,3}$/.test(v) && +v >= 1 && +v <= 365),
    'Use comma-separated whole days from 1 to 365. The final day is always included.')
  return [...new Set(parts.map(Number))].sort((a,b) => a - b)
}
export function scheduleFor(end: string, settings: any = {}) {
  return [...(settings.before || [3, 7])].reverse().map(n => -n).concat(0, settings.after || [1, 7, 30])
    .map(offset => ({ offset, date: addDays(end, offset) }))
}
export function refreshReminders(ctx: Ctx) {
  const { b, today } = ctx
  const settings = b.settings.growth || {}
  const prior = new Map<string, any>()
  const fresh = new Set<string>()
  for (const j of b.jobs) if (j.kind === 'outreach') prior.set(j.key, j)
  function ensure(member: any, term: any, trigger: string, offset: number, day: string, channel = 'whatsapp') {
    const key = [b.id, term?.id || member.id, trigger, offset, channel].join(':')
    const existing = prior.get(key)
    fresh.add(key)
    if (existing) {
      if (existing.status !== 'sent') {
        existing.date = day
        if (existing.status === 'cancelled') existing.status = 'pending'
      }
      return
    }
    b.jobs.push({ id: id(), kind: 'outreach', key, memberId: member.id, termId: term?.id, trigger, offset, date: day, channel, status: 'pending' })
  }
  const terms = new Map<string, any[]>(), visits = new Map<string, Set<string>>(), balances = new Set<string>()
  for (const t of b.terms) {
    if (t.cancelled) continue
    if (!terms.has(t.memberId)) terms.set(t.memberId, [])
    terms.get(t.memberId)!.push(t)
  }
  for (const v of b.visits) {
    if (v.void || v.date < addDays(today, -29) || v.date > today) continue
    if (!visits.has(v.memberId)) visits.set(v.memberId, new Set())
    visits.get(v.memberId)!.add(v.date)
  }
  const payments = new Map<string, number>()
  for (const p of b.payments) payments.set(p.billId, (payments.get(p.billId) || 0) + p.amount)
  for (const bill of b.bills) if (!bill.void && bill.memberId && bill.total > (payments.get(bill.id) || 0)) balances.add(bill.memberId)
  for (const m of b.members) {
    if (m.left || (!m.whatsapp && !m.reminders)) continue
    const mine = terms.get(m.id) || []
    const latest = new Map<string, any>()
    for (const t of mine) if (!latest.has(t.type) || latest.get(t.type).start < t.start) latest.set(t.type, t)
    const frozen = (t: any) => t.frozenUntil >= today && (!t.frozenFrom || t.frozenFrom <= today)
    for (const term of latest.values()) {
      if (frozen(term)) continue
      for (const job of scheduleFor(term.end, settings)) {
        if (job.date < term.start) continue
        if (m.whatsapp) ensure(m, term, 'expiry', job.offset, job.date)
        if (m.reminders && job.offset <= 0) ensure(m, term, 'expiry', job.offset, job.date, 'phone')
      }
    }
    if (!m.whatsapp) continue
    const active = mine.find(t => t.type === 'Gym' && t.start <= today && t.end >= today)
    const dates = [...(visits.get(m.id) || [])].sort()
    const last = dates.at(-1)
    if (active && !frozen(active) && dates.length >= 4 && last && diff(today, last) >= (b.settings.riskDays ?? 7))
      ensure(m, active, 'missed', Number(last.replaceAll('-', '')), today)
    if (balances.has(m.id)) ensure(m, undefined, 'dues', +today.replaceAll('-', ''), today)
    if (m.birth?.slice(5) === today.slice(5)) ensure(m, undefined, 'birthday', +today.slice(0,4), today)
  }
  for (const job of prior.values()) if (!fresh.has(job.key) && job.status !== 'sent') job.status = 'cancelled'
}

function publicContact(ctx: Ctx, p: any) {
  assert(ctx.qr === 'join' || ctx.qr === 'counter', 'Open a valid counter or join QR to continue.', 403)
  const { b, today } = ctx
  const name = clean(p.name, 90, true), mobile = phone(p.mobile)
  assert(name.length >= 2, 'Enter your full name.')
  const source = ['Instagram', 'WhatsApp', 'Referral', 'Online', 'Counter'].includes(p.source) ? p.source : ctx.qr === 'counter' ? 'Counter' : 'Online'
  assert(!b.members.some((m: any) => m.mobile === mobile), 'Please contact the desk to check your membership.', 409)
  return { name, mobile, source, date: today, time: ctx.time, created: ctx.now, whatsapp: p.whatsapp === true }
}
function request(ctx: Ctx, p: any) {
  const { b, today } = ctx
  const contact = publicContact(ctx,p)
  assert(!b.requests.some((r: any) => r.mobile === contact.mobile && r.status === 'pending'), 'This number already has a request. Ask the desk for an update.', 409)
  const plan = lookup(b.plans,p.planId)
  assert(plan.online && plan.status === 'active', 'This package is not available online.')
  const offer = activeOffer(b,today)
  const discount = Math.round(plan.fee * (offer?.joinDiscount || 0) / 100)
  const base = plan.fee + plan.joining - discount
  const total = base + Math.round(base * (b.tax || 0) / 100)
  assert(p.total === total, 'The price has changed. Reload and check the total before continuing.', 409)
  const code = 'J-' + id().slice(0,8).toUpperCase()
  const birth = p.birth ? date(p.birth) : '', email = clean(p.email, 150)
  assert(!birth || birth < today, 'Enter a birth date in the past.')
  assert(!email || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email), 'Enter a valid email.')
  const medical = clean(p.medical,600), photo = clean(p.photo,220000)
  assert(!medical || p.consent === true, 'Please consent to storing the health note or leave it blank.')
  if (photo) {
    assert(/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(photo), 'Use a JPEG photo.')
    const data = Buffer.from(photo.split(',')[1], 'base64')
    assert(data[0] === 255 && data[1] === 216 && data[2] === 255 && data.at(-2) === 255 && data.at(-1) === 217, 'Invalid photo.')
  }
  let claim
  if (p.upi) {
    assert(total > 0 && b.upi?.enabled && b.upi.handle && p.handle === b.upi.handle, 'The gym’s UPI has changed or is unavailable. Choose pay at desk.')
    claim = { status: 'pending', amount: total, reference: clean(p.reference,80), payee: b.upi.handle, name: b.upi.name, created: ctx.now }
  }
  const row = { id:id(), code, ...contact, planId: plan.id, quote: structuredClone(plan), taxRate: b.tax || 0, total, discount, claim,
    birth, email, medical, consent: medical ? ctx.now : undefined, photo, gender: clean(p.gender,30),
    address: clean(p.address,300), emergency: p.emergency ? phone(p.emergency) : '', goal: clean(p.goal,250),
    referrer: clean(p.referrer,30), status:'pending' }
  b.requests.push(row)
  return { code }
}
function validateReference(b: any, row: any, reference: string) {
  const same = (value: any) => value?.trim().toLowerCase() === reference.toLowerCase()
  assert(!b.payments.some((p: any) => p.method === 'UPI' && same(p.reference)) &&
    !b.requests.some((r: any) => r.id !== row.id && r.claim?.status === 'confirmed' && same(r.claim.reference)),
    'Reference already in use. Review both transactions against the bank.',409)
}
function reviewRequest(ctx: Ctx, action: string, p: any) {
  const { b } = ctx
  authorize(ctx, 'inquiries')
  const row = lookup(b.requests,p.id)
  if (row.status === 'accepted' && action === 'accept') return { memberId: row.memberId }
  assert(row.status === 'pending', 'This request has already been processed.', 409)
  if (action === 'verify') {
    assert(['owner','manager'].includes(ctx.user.role) && can(ctx.user,'confirm'), 'A manager with UPI access must verify the transfer.',403)
    assert(row.claim?.status === 'pending', 'No claim is awaiting review.', 409)
    if (p.received === true) {
      const reference = clean(p.reference,80,true)
      validateReference(b,row,reference)
      Object.assign(row.claim,{ status:'confirmed', reference, reviewed:ctx.now, actor:ctx.user.id })
      log(ctx,row,'Bank receipt verified')
    } else {
      const reason = clean(p.reason,250,true)
      Object.assign(row.claim,{ status:'rejected', reason, reviewed:ctx.now, actor:ctx.user.id })
      log(ctx,row,'Not received: ' + reason)
    }
    return { status: row.claim.status }
  }
  if (action === 'reject') {
    assert(row.claim?.status !== 'pending','Check the bank claim before rejecting the request.')
    row.reason = clean(p.reason,250,true)
    row.status = row.claim?.status === 'confirmed' ? 'refund review' : 'rejected'
    log(ctx,row,'Rejected: ' + row.reason)
    return { status: row.status }
  }
  authorize(ctx,'members')
  authorize(ctx,'billing')
  assert(row.claim?.status !== 'pending', 'Verify the transfer first.')
  const verified = row.claim?.status === 'confirmed'
  if (verified) validateReference(b,row,row.claim.reference)
  const amount = verified ? row.total : integer(p.amount ?? 0,0,row.total)
  const method = verified ? 'UPI' : choice(p.method || 'Cash',['Cash','UPI','Bank','Card'])
  const start = date(p.start || ctx.today)
  assert(!b.members.some((m: any) => m.mobile === row.mobile), 'This number already belongs to a member. Resolve the duplicate first.',409)
  const result = admit(ctx, { ...row, date:ctx.today, quote: row.quote, start, amount, method, trainerId: p.trainerId,
    reference: verified ? row.claim.reference : clean(p.reference,80), note: 'Online application ' + row.code })
  Object.assign(row,{status:'accepted',memberId:result.memberId,accepted:ctx.now})
  log(ctx,row,'Admitted')
  for (const lead of b.leads) if (lead.mobile === row.mobile && !['joined','closed'].includes(lead.status)) markJoined(ctx,lead,result.memberId)
  return result
}
function markJoined(ctx: Ctx, row: any, memberId: string) {
  row.status = 'joined'
  row.memberId = memberId
  row.next = ''
  log(ctx,row,'Converted to member • pending outreach stopped')
}
function leadAction(ctx: Ctx, action: string, p: any) {
  const { b,today } = ctx
  if (action === 'trial') {
    const contact = publicContact(ctx,p)
    const next = appointment(p.next)
    assert(next && next >= today + 'T' + ctx.time, 'Choose an upcoming trial time.')
    assert(!b.leads.some((l: any) => l.mobile === contact.mobile && l.trial && l.status === 'open'), 'A trial already exists for this mobile. Contact the desk to reschedule.',409)
    const code = 'T-' + id().slice(0,8).toUpperCase()
    b.leads.push({ ...contact, id:id(), code, trial:'Requested', next, preferred:next, interest:clean(p.interest,100,true), status:'open', heat:'Warm' })
    return {code}
  }
  authorize(ctx,'inquiries')
  const row = p.id ? lookup(b.leads,p.id) : null
  if (action === 'convert' && row?.status === 'joined') return { memberId:row.memberId }
  assert(row?.status !== 'joined', 'This lead has already joined.',409)
  if (action === 'lead') {
    const mobile = phone(p.mobile)
    assert(!b.leads.some((l: any) => l.mobile === mobile && l.id !== row?.id && l.status === 'open'), 'An open lead already uses this mobile.',409)
    if (p.assignee) assert(b.staff.some((s: any) => s.active && s.id === p.assignee), 'Choose an active employee.')
    const data = { name:clean(p.name,90,true), mobile, interest:clean(p.interest,100), budget:integer(p.budget || 0,0,10000000000),
      heat:choice(p.heat || 'Warm',['Cold','Warm','Hot']), notes:clean(p.notes,900), assignee:p.assignee || '',
      source:choice(p.source || 'Walk-in',['Walk-in','Instagram','WhatsApp','Referral','Online','Counter']),
      next:row?.status === 'closed' ? '' : appointment(p.next), whatsapp:p.whatsapp === true }
    const target = row || { id:id(), date:today, time:ctx.time, created:ctx.now, status:'open' }
    Object.assign(target,data)
    log(ctx,target,row ? 'Contact updated' : 'Inquiry created')
    if (!row) b.leads.push(target)
    return { id:target.id }
  }
  assert(row,'Select an inquiry.')
  if (action === 'follow') {
    const outcome = clean(p.outcome,500,true)
    if (p.trial) {
      assert(row.trial,'Not a trial booking.')
      row.trial = choice(p.trial,['Requested','Confirmed','Rescheduled','Attended','No-show'])
      if (['Confirmed','Rescheduled'].includes(p.trial)) {
        row.preferred = appointment(p.preferred)
        assert(row.preferred, 'Select a trial time.')
      }
    }
    row.status = choice(p.status || 'open',['open','closed'])
    row.next = row.status === 'closed' ? '' : appointment(p.next)
    log(ctx,row,[row.trial, outcome, row.next ? 'Next: ' + row.next.replace('T',' ') : row.status === 'closed' ? 'Follow-ups stopped' : ''].filter(Boolean).join(' • '))
    return { id:row.id }
  }
  authorize(ctx,'members')
  if (p.planId) authorize(ctx,'billing')
  const result = admit(ctx,{ name:row.name, mobile:row.mobile, goal:row.interest, whatsapp:row.whatsapp,
    planId:p.planId || '', start:date(p.start || today), trainerId:p.trainerId, referrer:clean(p.referrer,30),
    amount:integer(p.amount || 0,0,10000000000), method:choice(p.method || 'Cash',['Cash','UPI','Bank','Card']),
    reference:clean(p.reference,80), note:'Converted from ' + row.source })
  markJoined(ctx,row,result.memberId)
  return result
}
export function growthAction(ctx: Ctx, action: string, p: any) {
  if (!action.startsWith('growth.')) return
  const { b } = ctx
  const op = action.slice(7)
  switch (op) {
    case 'apply': return request(ctx,p)
    case 'verify': case 'accept': case 'reject': return reviewRequest(ctx,op,p)
    case 'lead': case 'trial': case 'convert': case 'follow': return leadAction(ctx,op,p)
    case 'offer': {
      authorize(ctx,'settings')
      const from = p.from ? date(p.from) : '', until = p.until ? date(p.until) : ''
      assert(!from || !until || from <= until,'The offer must end on or after its start.')
      b.settings.offer = { active:p.active === true, text:clean(p.text,250,p.active === true), from, until,
        referralEnabled:p.referralEnabled === true, referralDays:integer(p.referralDays,1,90),
        discount:integer(p.discount,0,100), joinDiscount:integer(p.joinDiscount,0,100) }
      return { saved:true }
    }
    case 'schedule': {
      authorize(ctx,'settings')
      b.settings.riskDays = integer(p.riskDays,1,365)
      b.settings.renewalDays = integer(p.renewalDays,1,365)
      const before = parseOffsets(p.before), after = parseOffsets(p.after)
      const beforeText = clean(p.beforeText,800,true), afterText = clean(p.afterText,800,true)
      const quietFrom = time(p.quietFrom), quietTo = time(p.quietTo)
      b.settings.growth = { before, after, beforeText, afterText, quietFrom, quietTo, ownerSummary:p.ownerSummary === true }
      refreshReminders(ctx)
      return { saved:true }
    }
    case 'message': {
      authorize(ctx,'reminders')
      refreshReminders(ctx)
      const job = lookup(b.jobs,p.id)
      assert(job.kind === 'outreach' && job.channel === 'whatsapp' && job.status !== 'cancelled' && job.date === ctx.today,
        'This milestone is no longer due.',409)
      const member = lookup(b.members, job.memberId)
      assert(member.whatsapp && !member.left, 'This member has opted out or left the gym.')
      const intent = choice(p.intent,['open','sent','undo'])
      if (intent === 'open') {
        const { quietFrom = '21:00', quietTo = '09:00' } = b.settings.growth || {}
        const silent = quietFrom > quietTo ? ctx.time >= quietFrom || ctx.time < quietTo : ctx.time >= quietFrom && ctx.time < quietTo
        assert(!silent,'Quiet hours are active. Try again after ' + quietTo + '.')
        if (job.status !== 'sent') job.status = 'opened'
        job.openedAt = ctx.now
      } else if (intent === 'sent') {
        assert(job.status !== 'sent','Already marked sent.',409)
        job.status = 'sent'
        job.sentAt = ctx.now
      } else {
        assert(job.status === 'sent','This milestone was not marked sent.')
        job.status = 'pending'
        job.sentAt = null
      }
      log(ctx,job,intent)
      return { status:job.status }
    }
    default: assert(false,'Unknown growth action.',404)
  }
}
export function seedGrowth(b: any,today: string) {
  const samples = [
    ['Kavya Shah','9000016201','Instagram','Strength training','Hot','10:30'],
    ['Rohan Mehta','9000016202','Walk-in','Personal training','Warm','12:15'],
    ['Meera Sethi','9000016203','Online','Yoga','Warm','17:00'],
    ['Dev Joshi','9000016204','Referral','Gym membership','Cold','11:00'],
  ]
  samples.forEach(([name,mobile,source,interest,heat,at],i) => {
    const next = addDays(today, i < 2 ? 0 : 1) + 'T' + at
    b.leads.push({id:id(),name,mobile,source,interest,heat,date:addDays(today,-i),time:'09:00',next,
      whatsapp:true, status:'open',...(i === 2 ? {trial:'Requested',preferred:next} : {})})
  })
}

/** Once per branch-local date. A worker can deliver the in-app summary even when push is unavailable. */
export function ownerSummary(ctx: Ctx) {
  const { b, today, time } = ctx
  if (!b.settings.growth?.ownerSummary || time < '22:00' || b.settings.summaryDate === today) return false
  const collected = b.payments.filter((p:any) => p.date === today).reduce((n:number,p:any) => n+p.amount,0)
  const visitors = new Set(b.visits.filter((v:any) => v.date === today && !v.void).map((v:any) => v.memberId)).size
  const joined = b.members.filter((m:any) => m.joined === today).length
  const amount = (collected/100).toLocaleString('en-IN',{style:'currency',currency:'INR'})
  b.settings.lastSummary = [today, visitors+' visitors', joined+' joined', amount+' collected'].join(' · ')
  b.settings.summaryDate = today
  return true
}
