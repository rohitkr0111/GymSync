import test from 'node:test'
import assert from 'node:assert/strict'
import { emptyBranch, due, starterPlans, type Ctx } from '../src/server/core.ts'
import { admit } from '../src/server/ledger.ts'
import { applyReferral, growthAction, parseOffsets, refreshReminders, renewalDiscount, scheduleFor, ownerSummary } from '../src/server/growth.ts'

function fixture(): Ctx {
  const b = emptyBranch('Atlas Club')
  b.plans = starterPlans.map((p,i) => ({ ...p, id:String(i) }))
  b.upi = { enabled:true, handle:'atlas@example', name:'Atlas Club' }
  return { b, user:{ role:'owner', name:'Anita', id:'owner' }, today:'2026-11-29', time:'10:30', now:'2026-11-29T05:00:00.000Z', qr:'join', branches:[b] }
}
const applicant = { name:'Asha Rao', mobile:'+91 90000 11223', planId:'1', total:320000 }
test('S12: a free trial creates a lead, not a membership; conversion is idempotent and ends follow-ups', () => {
  const c = fixture()
  const result = growthAction(c,'growth.trial',{...applicant,next:'2026-12-01T15:30',interest:'Yoga'})
  assert.ok(result.code.startsWith('T-'))
  assert.equal(c.b.members.length,0)
  const lead = c.b.leads[0]
  assert.equal(lead.mobile,'9000011223')
  assert.throws(() => growthAction(c,'growth.trial',{...applicant,next:'2026-12-01T15:30',interest:'Yoga'}),/already/)
  growthAction(c,'growth.follow',{id:lead.id,trial:'Confirmed',preferred:lead.next,next:lead.next,outcome:'Called'})
  const first = growthAction(c,'growth.convert',{id:lead.id})
  const second = growthAction(c,'growth.convert',{id:lead.id})
  assert.equal(first.memberId,second.memberId)
  assert.equal(c.b.members.length,1)
  assert.equal(lead.status,'joined')
  assert.equal(lead.next,'')
  assert.equal(c.b.bills.length,0)
})
test('S12: quoted admission survives price and tax changes and a next-day approval', () => {
  const c = fixture()
  growthAction(c,'growth.apply', applicant)
  const row = c.b.requests[0]
  c.b.plans[1].fee = 990000
  c.b.tax = 18
  c.today = '2026-11-30'
  growthAction(c,'growth.accept',{id:row.id,amount:0})
  growthAction(c,'growth.accept',{id:row.id,amount:0})
  assert.equal(c.b.bills.length,1)
  assert.equal(due(c.b,c.b.bills[0]),320000)
  assert.equal(c.b.payments.length,0)
  assert.equal(c.b.terms[0].start,c.today)
})
test('S13: the 10 PM owner summary is opt-in, branch-local and generated once', () => {
  const c = fixture()
  c.time = '22:10'
  assert.equal(ownerSummary(c),false)
  c.b.settings.growth = {ownerSummary:true}
  assert.equal(ownerSummary({...c,time:'21:59'}),false)
  assert.equal(ownerSummary(c),true)
  assert.equal(ownerSummary(c),false)
  assert.match(c.b.settings.lastSummary,/0 visitors/)
})
test('S12: public scope, health consent, quotation and branch UPI review are enforced', () => {
  const c = fixture()
  assert.throws(() => growthAction({...c,qr:'gate'},'growth.apply',applicant),/QR/)
  assert.throws(() => growthAction(c,'growth.apply',{...applicant,medical:'Private'}),/consent/)
  assert.throws(() => growthAction(c,'growth.apply',{...applicant,total:1}),/price/)
  growthAction(c,'growth.apply',{...applicant,upi:true,handle:c.b.upi.handle})
  const id = c.b.requests[0].id
  assert.throws(() => growthAction(c,'growth.accept',{id}),/Verify/)
  const review = {id,received:true,reference:'0000123456'}
  assert.throws(() => growthAction({...c,user:{role:'reception'}},'growth.verify',review),/manager/)
  growthAction(c,'growth.verify',review)
  c.today = '2026-11-30'
  growthAction(c,'growth.accept',{id,amount:0})
  growthAction(c,'growth.accept',{id,amount:0})
  assert.equal(c.b.payments.length,1)
  assert.equal(c.b.payments[0].amount,320000)
  assert.equal(c.b.payments[0].reference,review.reference)
  assert.equal(due(c.b,c.b.bills[0]),0)
})
test('S13: offsets, deduplication, quiet hours, manual send and renewed milestone suppression', () => {
  assert.deepEqual(parseOffsets('7,3,7'),[3,7])
  assert.throws(() => parseOffsets('2,-1'))
  assert.deepEqual(scheduleFor('2027-02-26').map(j => j.date),
    ['2027-02-19','2027-02-23','2027-02-26','2027-02-27','2027-03-05','2027-03-28'])
  const c = fixture()
  const {memberId} = admit(c,{...applicant,seed:true,whatsapp:true})
  c.today = '2027-02-19'
  refreshReminders(c); refreshReminders(c)
  const jobs = c.b.jobs.filter((j:any) => j.trigger === 'expiry')
  assert.equal(jobs.length,6)
  const id = jobs[0].id
  assert.throws(() => growthAction({...c,time:'23:00'},'growth.message',{id,intent:'open'}),/Quiet hours/)
  growthAction(c,'growth.message',{id,intent:'open'})
  assert.equal(jobs[0].status,'opened')
  growthAction(c,'growth.message',{id,intent:'sent'})
  assert.equal(jobs[0].status,'sent')
  growthAction(c,'growth.message',{id,intent:'undo'})
  assert.equal(jobs[0].status,'pending')
  c.b.terms.push({id:'next',memberId,start:'2027-02-27',end:'2027-03-28',type:'Gym'})
  refreshReminders(c)
  assert.ok(jobs.every((j:any) => j.status === 'cancelled'))
  c.b.members[0].whatsapp = false
  refreshReminders(c)
  assert.ok(c.b.jobs.every((j:any) => j.status === 'cancelled'))
})
test('S13: one referral extends both paid memberships once and an early offer expires', () => {
  const c = fixture()
  c.b.settings.offer = { active:true,referralEnabled:true,referralDays:15,discount:10,until:'2027-03-09' }
  const input = {...applicant,amount:320000,method:'Cash',seed:true}
  admit(c,input)
  const second = admit(c,{...input,name:'Uma S',mobile:'9000011224',referrer:c.b.members[0].number})
  const m = c.b.members[1]
  applyReferral(c,m); applyReferral(c,m)
  assert.equal(c.b.terms[0].end,'2027-03-13')
  assert.equal(c.b.terms[1].end,'2027-03-13')
  assert.equal(renewalDiscount(c.b,second.memberId,c.b.plans[1],'2027-03-08'),27000)
  assert.equal(renewalDiscount(c.b,second.memberId,c.b.plans[1],'2027-03-11'),0)
})
