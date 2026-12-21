import test from 'node:test'
import assert from 'node:assert/strict'
import { emptyBranch, due, starterPlans, id, type Ctx } from '../src/server/core.ts'
import { operationsAction } from '../src/server/operations.ts'

function fixture() {
  const b=emptyBranch('Atlas Club')
  b.plans=starterPlans.map(p=>({...p,id:id()}))
  const user={id:'owner',role:'owner',name:'Vikram Singh',active:true}
  b.staff.push(user,{id:'trainer',name:'Meera Das',role:'trainer',active:true})
  const ctx:Ctx={b,user,today:'2026-11-30',time:'10:00',now:'2026-11-30T04:30:00.000Z',qr:'',branches:[b]}
  const act=(name:string,p:any={})=>operationsAction(ctx,'operations.'+name,p)
  const report=(p:any={})=>act('report',{from:'2026-11-01',to:'2026-11-30',...p})
  const load=(rows:any[])=>act('import',{rows,filename:'history.xlsx',signature:act('previewImport',{rows}).signature})
  return {b,ctx,act,report,load}
}
const identity={number:'A-100',mobile:'+91 90000 00111',name:'Sana Rao'}
const term={...identity,plan:'Half-yearly',start:'21/08/2026',fee:'5000',joined:'21/08/2026'}
const installments=[{...term,paid:'3000',paymentDate:'21/08/2026',method:'UPI',reference:'UTR-1',oldReceipt:'201'},{...term,paid:'1000',paymentDate:'10/09/2026',method:'Cash',oldReceipt:'290'}]
test('S07 • one historical term, two installments, old numbers, no new collections or repeat-import effect',()=>{
  const {b,act,report,load}=fixture()
  const preview=act('previewImport',{rows:installments})
  assert.deepEqual(preview.counts,{added:1,matched:1,skipped:0,rejected:0,terms:1,payments:2})
  assert.equal(b.members.length,0)
  load(installments)
  assert.equal(b.bills.length,1)
  assert.equal(b.terms.length,1)
  assert.equal(due(b,b.bills[0]),100000)
  assert.deepEqual(b.payments.map((p:any)=>p.oldReceipt),['201','290'])
  assert.equal(b.receiptSeq,0)
  assert.equal(report().summary.net,0)
  assert.equal(report({from:'2026-08-01'}).summary.net,400000)
  assert.equal(load(installments).counts.skipped,2)
  assert.equal(b.payments.length,2)
  assert.equal(b.imports.length,1)
  act('rollback',{id:b.imports[0].id,reason:'Wrong worksheet'})
  assert.deepEqual([b.members.length,b.terms.length,b.bills.length,b.payments.length],[0,0,0,0])
  load(installments)
  b.members[0].name='Edited after migration'
  assert.throws(()=>act('rollback',{id:b.imports[1].id,reason:'Retry'}),/record changed/)
})
test('S07 • rejects ambiguous identities, old receipts, impossible dates, overcollection and changed previews',()=>{
  const {b,act,load}=fixture()
  load(installments)
  const invalid=[
    {...identity,name:'Another Person'},
    {...identity,number:'A-222'},
    {...identity,mobile:'3000000000'},
    {...term,paid:500,method:'Cash'},
    {...term,paid:1500,method:'Cash',paymentDate:'2026-10-10'},
    {...term,paid:100,method:'Bank',oldReceipt:'290',paymentDate:'2026-10-10'},
    {...identity,birth:'31/02/2000'},
    {...term,plan:'No match'}
  ]
  const preview=act('previewImport',{rows:invalid})
  assert.equal(preview.counts.rejected,invalid.length)
  assert.throws(()=>act('import',{rows:[identity],signature:preview.signature}),/Preview changed/)
  assert.throws(()=>load(invalid),/Correct rejected rows/)
  assert.equal(b.members.length,1)
  assert.equal(b.payments.length,2)
})
test('S07 • returning member and separate memberships do not create duplicate accounts',()=>{
  const {b,load}=fixture()
  load([{...identity,plan:'Monthly',start:'01/02/2026'},{...identity,plan:'Monthly',start:'01/04/2026'}])
  assert.equal(b.members.length,1)
  assert.equal(b.terms.length,2)
  assert.equal(b.bills.length,2)
  assert.equal(b.payments.length,0)
})
test('S07 • maps 5,000 historical members in one tracked batch',()=>{
  const {b,load}=fixture()
  const rows=Array.from({length:5000},(_,n)=>({name:'Test '+n,mobile:String(9100000000+n)}))
  assert.throws(()=>load([...rows,identity]),/5,000/)
  assert.equal(load(rows).counts.added,5000)
  assert.equal(b.members.length,5000)
  assert.equal(new Set(b.members.map((m:any)=>m.number)).size,5000)
})
test('S18 • payable units locked and paid once, with adjustment history',()=>{
  const {b,act,report}=fixture()
  const p={staffId:'trainer',month:'2026-11'}
  act('shift',{...p,effective:'2026-11-27',joined:'2026-11-27',basis:'Daily',rate:'1000',start:'09:00',end:'17:00'})
  assert.throws(()=>act('approve',{...p,amount:0}),/unmarked/)
  ;['Present','Half day','Week off','Leave'].forEach((status,i)=>act('mark',{...p,status,day:'2026-11-'+(27+i),reason:'Register'}))
  assert.equal(act('mark',{all:true,day:'2026-11-30'}).count,1)
  const preview=act('previewPay',p)
  assert.equal(preview.amount,250000)
  assert.equal(preview.units,2.5)
  assert.equal(act('previewPay',{...p,additions:200,commission:'45.75',deductions:15}).amount,273075)
  const first=act('approve',{...p,amount:preview.amount})
  assert.throws(()=>act('mark',{...p,day:'2026-11-30',status:'Present',reason:'Late correction'}),/locked/)
  act('reopen',{...first,reason:'Verify adjustment'})
  const lock=act('approve',{...p,amount:preview.amount})
  const payload={...lock,method:'Bank',date:'2026-11-30',reference:'SAL-12'}
  act('pay',payload)
  assert.throws(()=>act('pay',payload),/unpaid/)
  assert.equal(b.expenses.length,1)
  assert.equal(report().summary.expenses,250000)
  assert.throws(()=>act('removeExpense',{id:b.expenses[0].id,reason:'Do not allow'}),/salary/)
})
test('S18 • staff QR, rotating display, duplicate and overnight review',()=>{
  const {act,ctx,b}=fixture()
  act('punchMode',{mode:'rotating'})
  const {code}=act('code')
  const owner=ctx.user
  ctx.user=b.staff[1]
  assert.throws(()=>act('code'),/access/)
  assert.throws(()=>act('punch',{code}),/QR/)
  ctx.qr='staff'
  assert.throws(()=>act('punch',{code:'wrong'}),/display/)
  act('punch',{code})
  assert.throws(()=>act('punch',{code}),/already/)
  assert.equal(b.attendance[0].status,'Present')
  ctx.today='2026-12-01'
  ctx.now='2026-12-01T03:00:00.000Z'
  ctx.user=owner; const fresh=act('code');ctx.user=b.staff[1]
  act('punch',{code:fresh.code,out:true})
  assert.equal(b.punches[0].outDay,ctx.today)
  ctx.user=owner
  act('reviewPunch',{id:b.punches[0].id,reason:'Overnight shift approved'})
  assert.equal(b.punches[0].reviewed.actor,owner.name)
  assert.equal(b.visits.length,0)
})
test('S19 • stock and money use a single order, tax and discount to paise, full return recorded once',()=>{
  const {b,act,report}=fixture()
  b.tax=18
  act('product',{name:'Water bottle',sku:'BTL',category:'Gear',stock:3,low:2,price:'200.45',cost:'110'})
  const x=b.products[0]
  const p={items:[{productId:x.id,quantity:2,price:x.price}],discount:'0.90',method:'Card'}
  const sale=act('sale',p)
  assert.equal(sale.paymentId,b.payments[0].id)
  assert.equal(x.stock,1)
  assert.equal(report().summary.retail,47200)
  assert.throws(()=>act('sale',p),/stock/)
  assert.equal(b.payments.length,1)
  const reversal={billId:b.bills[0].id,reason:'Unused bottle',restock:true}
  act('return',reversal)
  assert.throws(()=>act('return',reversal),/return/)
  assert.equal(b.payments.length,2)
  assert.equal(x.stock,3)
  assert.equal(report().summary.retail,0)
  assert.equal(report().summary.dues,0)
})
test('S19 • ₹39,194 confirmed less ₹29,491 posted gives ₹9,703. No pending claims, software orders or open bills in cash basis',()=>{
  const {b,act,ctx,report}=fixture()
  b.payments.push({id:'a',date:ctx.today,amount:2289800,kind:'payment',method:'Cash',receipt:'1'},{id:'b',date:ctx.today,amount:1629600,kind:'payment',method:'UPI',receipt:'2'})
  b.claims.push({amount:100000,status:'pending'});b.orders.push({amount:120000,status:'active'})
  b.bills.push({id:'x',title:'Monthly',category:'Gym',date:ctx.today,total:20000})
  act('expense',{category:'Rent',date:ctx.today,amount:'29491',method:'Bank'})
  const r=report({export:true})
  assert.deepEqual([r.summary.net,r.summary.expenses,r.summary.profit,r.summary.dues],[3919400,2949100,970300,20000])
  const e=b.expenses[0]
  act('expense',{id:e.id,category:e.category,date:e.date,method:e.method,amount:'29490.99'})
  assert.equal(report().summary.profit,970301)
  assert.equal(e.history[0].amount,2949100)
  act('removeExpense',{id:e.id,reason:'Misposted'})
  assert.equal(report().summary.expenses,0)
  assert.equal(report({to:'2026-11-29'}).summary.net,0)
})
test('S20 • only permitted branches and reports; edits, own pay, export and payroll never inherit from reports',()=>{
  const {ctx,b,act,report}=fixture()
  const other=emptyBranch('Second branch')
  other.expenses.push({id:'b',date:ctx.today,amount:19999,category:'Rent',method:'Cash',note:'Restricted'})
  ctx.branches.push(other)
  assert.equal(report().summary.expenses,0)
  const r=report({branch:'all'})
  assert.equal(r.summary.expenses,19999)
  assert.equal(JSON.stringify(r).includes('Restricted'),false)
  assert.throws(()=>report({branch:'unrelated'}),/Branch/)
  ctx.user={...b.staff[1],permissions:['reports','own','expenses','expenses.read']}
  assert.throws(()=>report({branch:other.id}),/Branch/)
  assert.throws(()=>report({branch:'all'}),/Branch/)
  assert.throws(()=>report({export:true}),/access/)
  for(const a of ['previewPay','approve','pay','previewImport','expense','stock','sale'])assert.throws(()=>act(a),/access/)
  ctx.user={role:'member'}
  assert.throws(()=>report(),/access/)
  assert.throws(()=>act('punch'),/access/)
})
