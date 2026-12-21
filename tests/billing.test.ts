import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { addDays, current, diff, due, emptyBranch, id, starterPlans, type Ctx } from '../src/server/core.ts'
import { admit } from '../src/server/ledger.ts'

// Never use the developer's running demo or configured production database.
const dir=mkdtempSync(join(tmpdir(),'gymsync-billing-'))
const old={...process.env}
Object.assign(process.env,{DATA_DIR:dir,DEMO:'true',NODE_ENV:'test'})
delete process.env.MONGODB_URI
const {initial,transaction,close}=await import('../src/server/store.ts')
const {dispatch,view}=await import('../src/server/service.ts')
after(async()=>{
  await close()
  for(const key of ['DATA_DIR','DEMO','NODE_ENV','MONGODB_URI']){
    if(old[key]===undefined)delete process.env[key]
    else process.env[key]=old[key]
  }
  rmSync(dir,{recursive:true,force:true})
})

const owner={role:'owner',id:'owner',name:'Owner'}
const manager={role:'manager',id:'manager',name:'Manager',permissions:['billing','confirm']}
const reception={role:'reception',id:'desk',name:'Reception'}
const first='2026-11-29'
function context(db:any,actor:any=owner,today=first):Ctx {
  return {b:db.branches[0],user:actor,branches:db.branches,today,time:'10:15',qr:'',now:today+'T04:45:00Z'}
}
function fixture(today=first) {
  const b=emptyBranch('Atlas Club'),db=initial()
  db.branches.push(b)
  b.city='Bhopal';b.staff.push(owner,manager,reception)
  b.subscription={status:'active',until:'2030-12-31'}
  b.upi={enabled:true,name:'Atlas Club',handle:'test@demo'}
  b.plans=starterPlans.map((p:any)=>({...p,id:id()}))
  const c=context(db,owner,today)
  const params={name:'Asha Rao',mobile:'9100000001',whatsapp:true,planId:b.plans[1].id,method:'Cash',amount:220000}
  const register=(overrides:any={})=>admit(c,{...params,seed:true,...overrides})
  const act=(action:string,p:any,actor:any=owner)=>dispatch(db,{...c,user:actor},action,p)
  return {db,b,c,params,register,act}
}
const member=(memberId:string)=>({role:'member',id:memberId,memberId,name:'Asha Rao'})
const approve=(id:string)=>({id,checked:true,confirm:true})
const invoke=(action:string,p:any,actor:any=owner)=>transaction(db=>dispatch(db,context(db,actor),action,p))
const read=()=>transaction(db=>db.branches[0],true)

test('S05 • first and last valid day, allowance, actual freeze duration, future-term shifts and reminder cancellation',()=>{
  const {act,b,register,c}=fixture()
  const {memberId}=register(), t=b.terms[0]
  assert.equal(t.end,'2027-02-26')
  assert.equal(diff(t.end,first),89)
  assert.equal(current(b,memberId,t.end)?.id,t.id)
  assert.equal(current(b,memberId,addDays(t.end,1)),undefined)
  const renewal=act('sell',{memberId,planId:t.planId,amount:0})
  const next=b.terms[1]
  assert.equal(next.start,'2027-02-27')
  assert.equal(next.joining,0)
  assert.equal(b.bills.find((x:any)=>x.id===renewal.billId).total,270000)
  assert.throws(()=>act('sell',{memberId,planId:t.planId,start:t.end}),/overlap/)
  const change=(mode:string,details:any)=>act('term',{mode,reason:'Travel',termId:t.id,...details})
  assert.throws(()=>change('Freeze',{date:first,until:addDays(first,10)}),/allowance/)
  change('Freeze',{date:first,until:addDays(first,2)})
  assert.equal(t.end,'2027-03-01')
  assert.equal(next.start,'2027-03-02')
  c.today=addDays(first,1)
  change('Resume',{date:c.today})
  assert.equal(t.freezes[0].days,1)
  assert.equal(t.end,'2027-02-27')
  assert.equal(next.start,'2027-02-28')
  assert.throws(()=>change('Resume',{date:c.today}),/freeze/)
  change('Adjust',{days:2})
  assert.equal(next.start,'2027-03-02')
  change('Adjust',{days:-2})
  assert.equal(next.start,'2027-02-28')
  const scheduled=b.jobs.filter((j:any)=>j.trigger==='expiry'&&j.status==='pending')
  assert.ok(scheduled.length>0 && scheduled.every((j:any)=>j.termId===next.id))
  assert.ok(scheduled.some((j:any)=>j.date===next.end))
  change('Cancel',{date:c.today,decision:'No refund'})
  assert.equal(current(b,memberId,c.today),undefined)
  assert.equal(t.decision,'No refund')
  assert.equal(b.payments.length,1)
})

test('S05/S06 • registration-only preserves referral, first admission charges joining, lapsed renewal starts today',()=>{
  const {b,act,c,register}=fixture()
  register({name:'Sana Rao',mobile:'9100000002',planId:undefined,amount:0})
  const {memberId}=register({planId:undefined,amount:0,referrer:b.members[0].number})
  assert.deepEqual([b.terms.length,b.bills.length,b.payments.length],[0,0,0])
  const sale={memberId,planId:b.plans[0].id,amount:0}
  c.today='2026-12-01'
  act('sell',sale)
  assert.equal(b.bills[0].total,150000)
  assert.equal(b.members[1].joined,first)
  assert.equal(b.members[1].referrerId,b.members[0].id)
  assert.equal(b.payments.length,0)
  c.today='2027-01-28'
  act('sell',sale)
  assert.equal(b.terms[1].start,c.today)
  assert.equal(b.bills[1].joining,0)
  assert.equal(b.members.length,2)
})

test('S08/S22 • admission survives reload, two installments produce distinct immutable receipts, reversal and refund are signed',async()=>{
  const {db,params}=fixture()
  await transaction(state=>Object.assign(state,db))
  const saved=await invoke('admit',params)
  assert.match(saved.pin,/^\d{4}$/)
  const b=await read(),bill=b.bills[0]
  assert.deepEqual([bill.total,b.payments[0].amount,due(b,bill)],[320000,220000,100000])
  const firstReceipt=structuredClone(b.payments[0])
  const p={billId:saved.billId,method:'UPI',amount:100000,reference:'TX-100'}
  const attempts=await Promise.allSettled([invoke('collect',p),invoke('collect',p,manager)])
  assert.equal(attempts.filter(x=>x.status==='fulfilled').length,1)
  const paid=await read()
  assert.equal(paid.payments.length,2)
  assert.notEqual(paid.payments[0].receipt,paid.payments[1].receipt)
  assert.equal(paid.payments[1].prior,220000)
  assert.equal(paid.payments[1].remaining,0)
  await assert.rejects(invoke('reverse',{id:paid.payments[1].id,reason:'Error'},reception),/access/)
  await invoke('reverse',{id:paid.payments[1].id,reason:'Posted to wrong member'})
  await assert.rejects(invoke('reverse',{id:paid.payments[1].id,reason:'Duplicate'}),/reverse/)
  await invoke('refund',{id:firstReceipt.id,amount:10001,reason:'Partial reimbursement'})
  await assert.rejects(invoke('refund',{id:firstReceipt.id,amount:210000,reason:'Excess'}),/reverse/)
  const corrected=await read()
  assert.equal(due(corrected,bill),110001)
  assert.deepEqual(corrected.payments.map((p:any)=>p.amount),[220000,100000,-100000,-10001])
  assert.deepEqual(corrected.payments[0],firstReceipt)
  for(const actor of [owner,member(saved.memberId)]) {
    const snapshot=await transaction(state=>view(state,context(state,actor)),true)
    assert.equal(due(snapshot.b,snapshot.b.bills[0]),110001)
    assert.equal(snapshot.b.payments[0].receipt,firstReceipt.receipt)
  }
  assert.equal((await read()).receiptSeq,4)
})

test('S08 • quoted tax and discount, overpayment rollback, duplicate UPI references, inactive branch',async()=>{
  const {db,b,params}=fixture()
  b.tax=18
  await transaction(state=>Object.assign(state,db))
  await assert.rejects(invoke('admit',{...params,discount:5000},reception),/approve/)
  await assert.rejects(invoke('admit',{...params,amount:500000}),/exceeds/)
  assert.equal((await read()).members.length,0)
  const r=await invoke('admit',{...params,discount:20000,method:'UPI',reference:'Paid-ABC',amount:150000})
  const sold=(await read()).bills[0]
  assert.deepEqual([sold.discount,sold.tax,sold.total],[20000,54000,354000])
  await assert.rejects(invoke('collect',{billId:r.billId,method:'UPI',amount:1000,reference:'paid-abc'}),/Duplicate/)
  await transaction(state=>{state.branches[0].subscription.status='pending'})
  await assert.rejects(invoke('collect',{billId:r.billId,method:'Cash',amount:1000}),/Activate/)
  assert.equal((await read()).payments.length,1)
})

test('S09/S11 • failed bank review rolls back claim state; rejected and corrected claim retains plan dates',async()=>{
  const {db,b,register}=fixture()
  const saved=register({method:'UPI',reference:'used-1'}),who=member(saved.memberId)
  const p={billId:saved.billId,amount:100000,reference:'used-1'}
  const dates=[b.terms[0].start,b.terms[0].end]
  b.upi.enabled=false
  await transaction(state=>Object.assign(state,db))
  await assert.rejects(invoke('portal.claim',p,who),/UPI account/)
  await transaction(state=>{state.branches[0].upi.enabled=true})
  const claim=await invoke('portal.claim',p,who)
  await assert.rejects(invoke('claim.review',approve(claim.id)),/Duplicate/)
  const failed=await read()
  assert.equal(failed.claims[0].status,'pending')
  assert.equal(failed.payments.length,1)
  await invoke('claim.review',{id:claim.id,confirm:false,reason:'This reference was used previously.'})
  const corrected=await invoke('portal.claim',{...p,reference:'fresh-2'},who)
  await invoke('claim.review',approve(corrected.id),manager)
  const updated=await read()
  assert.equal(due(updated,updated.bills[0]),0)
  assert.deepEqual(updated.claims.map((r:any)=>r.status),['rejected','confirmed'])
  assert.deepEqual([updated.terms[0].start,updated.terms[0].end],dates)
})

test('S11/S22 • one renewal on two competing approvals, original price and tax snapshot survive catalogue edits',async()=>{
  const {db,b,register}=fixture()
  const saved=register(),who=member(saved.memberId)
  const plan=b.plans[1],p={method:'UPI',reference:'RENEW-1',planId:plan.id,total:270000}
  await transaction(state=>Object.assign(state,db))
  await invoke('portal.renew',p,who)
  await assert.rejects(invoke('portal.renew',p,who),/already/)
  const request=(await read()).renewals[0]
  await invoke('plan.save',{...plan,fee:399900})
  await transaction(state=>{state.branches[0].tax=18})
  await assert.rejects(invoke('renew.review',approve(request.id),reception),/access/)
  const attempts=await Promise.allSettled([invoke('renew.review',approve(request.id),manager),invoke('renew.review',approve(request.id))])
  assert.equal(attempts.filter(x=>x.status==='fulfilled').length,1)
  const updated=await read()
  assert.equal(updated.terms.length,2)
  assert.equal(updated.terms[1].start,'2027-02-27')
  assert.equal(updated.terms[1].joining,0)
  assert.equal(updated.bills[1].total,270000)
  assert.equal(updated.payments[1].amount,270000)
  assert.equal(updated.renewals[0].status,'confirmed')
  assert.equal(updated.payments.length,2)
})

test('S11 • declining renewal leaves membership untouched, desk approval makes a bill but no receipt',()=>{
  const {b,register,act}=fixture()
  const saved=register(),who=member(saved.memberId)
  const p={method:'Desk',planId:b.plans[1].id,total:270000}
  act('portal.renew',p,who)
  act('renew.review',{id:b.renewals[0].id,confirm:false,reason:'Dates need revising'})
  assert.equal(b.terms.length,1)
  act('portal.renew',p,who)
  act('renew.review',approve(b.renewals[1].id))
  assert.equal(b.terms.length,2)
  assert.equal(b.payments.length,1)
  assert.equal(due(b,b.bills[1]),270000)
})
