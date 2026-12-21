import test, { after } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import bcrypt from 'bcryptjs'
import { addDays, can, due, emptyBranch, id, roles, starterPlans } from '../src/server/core.ts'
import { admit } from '../src/server/ledger.ts'

// Import storage only after redirecting it to this test's disposable database.
const dir = mkdtempSync(join(tmpdir(), 'gymsync-access-'))
const saved = { ...process.env }
process.env.DATA_DIR = dir
process.env.NODE_ENV = 'test'
process.env.DEMO = 'true'
delete process.env.MONGODB_URI
const { initial, transaction, close } = await import('../src/server/store.ts')
const { auth, identify, digest } = await import('../src/server/auth.ts')
const { dispatch, view } = await import('../src/server/service.ts')
after(async () => {
  await close()
  for (const key of ['DATA_DIR','NODE_ENV','DEMO','MONGODB_URI']) {
    if (saved[key] == null) delete process.env[key]
    else process.env[key] = saved[key]
  }
  rmSync(dir, { recursive:true, force:true })
})

const today = '2026-12-27'
const password = 'Demo-only owner access'
const hash = bcrypt.hashSync(password, 4)
const report = { from:today, to:today, export:true }
const forbidden = (fn:()=>unknown) => assert.throws(fn, (e:any)=>e.status===403)

function fixture() {
  const db = initial()
  function branch(name:string, org:string) {
    const b = emptyBranch(name)
    Object.assign(b, { org, demoDate:today, subscription:{status:'trial',until:addDays(today,14)},
      plans:starterPlans.map(p=>({...p,id:id()})) })
    db.branches.push(b)
    return b
  }
  const gym = branch('Atlas Club','atlas'), north = branch('Atlas North','atlas'), other = branch('Another gym','unrelated')
  // Build real grants, then authenticate each demo account through the session service.
  function signIn(role:string, grants:any[], org = 'atlas', permissions = roles[role]) {
    const user = { id:id(), role, org, name:role, email:id()+'@example.test', version:0, hash, demo:true }
    db.users.push(user)
    for (const b of grants) b.staff.push({ id:user.id, role, name:user.name, email:user.email, active:true, permissions })
    const out:any = auth(db,'demo',{email:user.email},identify(db,''),'')
    return out.sid as string
  }
  const owner = signIn('owner',[gym,north])
  const operator = signIn('operator',[],'platform')
  const manager = signIn('manager',[gym],'atlas',[...roles.manager,'confirm'])
  const reception = signIn('reception',[gym])
  const trainer = signIn('trainer',[gym])
  const helper = signIn('helper',[gym])
  const otherOwner = signIn('owner',[other],'unrelated')
  function enrol(b:any,sid:string,name:string,mobile:string,amount:number) {
    const c = identify(db,sid,b.id)
    const result = admit(c,{name,mobile,planId:b.plans[1].id,start:today,amount,method:'Cash',seed:true,
      birth:'1999-01-21',email:mobile+'@example.test',medical:'Private safety note',consent:true})
    const m = b.members.find((x:any)=>x.id===result.memberId)
    m.version=0
    return m
  }
  const asha = enrol(gym,owner,'Asha Rao','9000001201',220000)
  const bala = enrol(gym,owner,'Bala Rao','9000001202',320000)
  const neha = enrol(north,owner,'Neha Das','9000001211',300000)
  const outsider = enrol(other,otherOwner,'Not in Atlas','9000001221',123456)
  const member = id()
  db.sessions.push({hash:digest(member),memberId:asha.id,branchId:gym.id,version:asha.version,expires:Date.now()+60000})
  const context = (sid:string,branchId?:string,token?:string) => identify(db,sid,branchId,token)
  const run = (sid:string,op:string,p:any={},branchId?:string):any => dispatch(db,context(sid,branchId),op,p)
  const read = (sid:string,branchId?:string,token?:string) => view(db,context(sid,branchId,token))
  return { db,gym,north,other,owner,operator,manager,reception,trainer,helper,member,asha,bala,neha,outsider,context,run,read,signIn }
}

test('S04/S20: expiry hides daily records but preserves authorized reports and reactivation', () => {
  const {gym,owner,reception,trainer,member,read,run}=fixture()
  gym.subscription.until=addDays(today,-1)
  for(const sid of [owner,reception,trainer,member]){
    const state=read(sid,gym.id)
    assert.equal(state.active,false)
    assert.equal(state.b.members?.length||0,0)
    assert.equal(state.b.payments,undefined)
    assert.equal(state.b.qr,undefined)
    assert.equal(state.b.measurements,undefined)
  }
  forbidden(()=>run(reception,'operations.report',report,gym.id))
  assert.ok(run(owner,'operations.report',report,gym.id).rows.length)
  assert.ok(read(owner,gym.id).policy.tiers.length)
  assert.ok(run(owner,'subscription.order',{tier:'Studio'},gym.id).orderId)
  gym.subscription.until=addDays(today,1)
  assert.equal(read(owner,gym.id).b.members.length,2)
})

test('S04: copy only the price list, block inactive work and recover one failed software purchase', () => {
  const {db,gym,owner,operator,run,read} = fixture()
  gym.upi={enabled:true,handle:'atlas@example',name:gym.name}
  const {switchTo} = run(owner,'branch.add',{name:'Atlas East',city:'Bhopal',copy:gym.id})
  const east = db.branches.find((b:any)=>b.id===switchTo)
  east.demoDate=today
  assert.equal(east.subscription.status,'pending')
  assert.deepEqual(east.plans.map((p:any)=>p.fee),gym.plans.map((p:any)=>p.fee))
  assert.notEqual(east.plans[0].id,gym.plans[0].id)
  assert.deepEqual(east.staff.map((s:any)=>s.role),['owner'])
  for(const key of ['members','visits','terms','payments','bills','claims','orders']) assert.equal(east[key].length,0)
  for(const key of Object.keys(gym.qr)) assert.notEqual(east.qr[key],gym.qr[key])
  assert.equal(east.upi.enabled,false)
  forbidden(()=>run(owner,'plan.save',{...east.plans[0],fee:123456},east.id))
  run(owner,'subscription.order',{tier:'Studio',fail:true},east.id)
  assert.equal(east.orders[0].status,'failed')
  assert.equal(read(owner,east.id).active,false)
  assert.equal(read(owner,gym.id).active,true)
  const {orderId} = run(owner,'subscription.order',{tier:'Studio'},east.id)
  const settle = {branch:east.id,id:orderId,reference:'TEST-SOFTWARE-1'}
  forbidden(()=>run(owner,'operator.confirm',settle))
  run(operator,'operator.confirm',settle)
  assert.equal(east.subscription.until,addDays(today,29))
  assert.equal(east.orders[1].actor,read(operator).user.id)
  assert.equal(east.audit.filter((a:any)=>a.orderId===orderId).length,1)
  assert.throws(()=>run(operator,'operator.confirm',settle),/Order unavailable/)
  assert.equal(gym.subscription.status,'trial')
  run(owner,'plan.save',{...east.plans[0],fee:123456},east.id)
  assert.equal(east.plans[0].fee,123456)
  assert.equal(gym.plans[0].fee,100000)
  assert.equal(run(owner,'operations.report',report,east.id).summary.net,0)
  assert.equal(run(owner,'operations.report',{...report,branch:'all'},east.id).summary.net,840000)
})

test('S04/S15: platform policy and invoices do not grant staff or member access', () => {
  const {owner,operator,manager,gym,run,read} = fixture()
  const config = {days:17,monthly:180000,annual:1600000,warning:3,grace:1,code:'WINTER-TEST'}
  for(const sid of [owner,manager]) forbidden(()=>run(sid,'operator.policy',config))
  run(operator,'operator.policy',config)
  const state = read(operator)
  assert.equal(state.policy.tiers[0].fee,config.monthly)
  assert.deepEqual(state.policy.codes,[{code:'WINTER-TEST',days:17}])
  assert.equal(state.b,null)
  assert.equal(state.branches.length,3)
  for(const b of state.branches) {
    assert.ok(b.orders)
    for(const field of ['members','payments','claims','staff','measurements','payruns','qr','upi']) assert.equal(b[field],undefined)
  }
  forbidden(()=>read(operator,gym.id))
  forbidden(()=>run(operator,'operations.report',report))
  forbidden(()=>run(operator,'branch.add',{name:'Unauthorized'}))
  assert.equal(gym.plans[0].fee,100000)
})

test('S15/S20: every role is scoped on reads, writes, reports and private file references', () => {
  const {db,gym,north,other,owner,manager,reception,trainer,helper,member,asha,bala,neha,outsider,run,read} = fixture()
  for(const sid of [owner,manager,reception,trainer,helper,member]) {
    forbidden(()=>read(sid,other.id))
    if(sid!==owner) forbidden(()=>read(sid,north.id))
    const state = read(sid,gym.id)
    assert.ok(!JSON.stringify(state).includes(outsider.mobile))
    assert.ok(!JSON.stringify(state).includes(neha.mobile))
    forbidden(()=>run(sid,'operations.report',{...report,branch:other.id},gym.id))
  }
  assert.equal(run(owner,'operations.report',report,gym.id).summary.net,540000)
  assert.equal(run(owner,'operations.report',report,north.id).summary.net,300000)
  forbidden(()=>run(manager,'operations.report',{...report,branch:'all'},gym.id))
  assert.throws(()=>run(owner,'member.edit',{memberId:neha.id,name:'Changed',mobile:neha.mobile},gym.id),/Member not found/)
  assert.equal(neha.name,'Neha Das')
  const fileId = id()
  db.files.push({id:fileId,branchId:north.id,type:'image/jpeg'})
  forbidden(()=>run(owner,'operations.expense',{fileId,category:'Rent',amount:'1500',date:today,method:'Cash'},gym.id))
  assert.equal(gym.expenses.length,0)
  const self=read(member).b
  assert.deepEqual(self.members.map((m:any)=>m.id),[asha.id])
  for(const field of ['bills','payments','terms']) assert.ok(self[field].every((r:any)=>r.memberId===asha.id))
  assert.ok(!JSON.stringify(self).includes(bala.mobile))
  assert.equal(read(reception).b.members[0].medical,undefined)
  assert.equal(read(helper).b.members.length,0)
  assert.equal(read(helper).b.payments.length,0)
  const helperId=read(helper).user.id
  gym.shifts.push({id:id(),staffId:helperId,rate:100000,start:'08:00',end:'16:00'})
  gym.payruns.push({id:id(),staffId:helperId,amount:250000},{id:id(),staffId:read(trainer).user.id,amount:320000})
  assert.equal(read(helper).b.shifts[0].start,'08:00')
  assert.equal(read(helper).b.shifts[0].rate,undefined)
  assert.deepEqual(read(helper).b.payruns,[])
  assert.deepEqual(read(trainer).b.payruns.map((p:any)=>p.amount),[320000])
  const helperGrant=gym.staff.find((g:any)=>g.id===helperId)
  helperGrant.custom=true
  helperGrant.permissions=['own','ownSalary']
  assert.deepEqual(read(helper).b.payruns.map((p:any)=>p.amount),[250000])
  assert.equal(read(trainer).b.payments.length,0)
})

test('S15: multi-branch grant, preset restoration, credential reset, suspension and owner protection', () => {
  const {db,gym,north,owner,manager,run,read,context} = fixture()
  const fields = {role:'reception',name:'Uma',email:'uma@example.test',branches:[gym.id,north.id],active:true,custom:false}
  forbidden(()=>run(manager,'staff.save',fields))
  const invite = run(owner,'staff.save',fields)
  assert.ok(invite.credential)
  const staff = gym.staff.find((s:any)=>s.email===fields.email)
  const account=db.users.find((u:any)=>u.id===staff.id)
  assert.equal(north.staff.find((s:any)=>s.email===fields.email).id,staff.id)
  const sid=id()
  db.sessions.push({uid:staff.id,hash:digest(sid),branchId:gym.id,version:account.version,expires:Date.now()+60000})
  assert.equal(read(sid,north.id).b.members.length,1)
  run(owner,'staff.save',{...fields,id:staff.id,custom:true,permissions:['classes','billing','billing.read']})
  assert.equal(context(sid).user.role,'public')
  forbidden(()=>read(sid,gym.id))
  assert.ok(can(staff,'classes.edit'))
  assert.ok(can(staff,'billing'))
  assert.ok(!can(staff,'billing.edit'))
  run(owner,'staff.save',{...fields,id:staff.id,custom:true,permissions:['classes']})
  assert.ok(!can(staff,'billing'))
  run(owner,'staff.save',{...fields,id:staff.id})
  assert.deepEqual(staff.permissions,roles.reception)
  const reset=run(owner,'staff.reset',{...fields,id:staff.id})
  assert.notEqual(reset.credential,invite.credential)
  assert.equal(bcrypt.compareSync(invite.credential,account.hash),false)
  assert.equal(bcrypt.compareSync(reset.credential,account.hash),true)
  run(owner,'staff.save',{...fields,id:staff.id,active:false})
  assert.equal(staff.active,false)
  assert.equal(north.staff.find((s:any)=>s.id===staff.id).active,false)
  forbidden(()=>auth(db,'login',{email:fields.email,password:reset.credential},context(''),''))
  run(owner,'staff.save',{...fields,id:staff.id,branches:[gym.id]})
  assert.equal(staff.active,true)
  assert.equal(north.staff.find((s:any)=>s.id===staff.id).active,false)
  forbidden(()=>run(owner,'staff.remove',{id:context(owner).user.id}))
  run(owner,'staff.remove',{...fields,id:staff.id})
  assert.ok(!read(owner).b.staff.some((s:any)=>s.id===staff.id))
})

test('S15/S16: reassignment immediately removes trainer records and blocks deep-link edits', async () => {
  const {db,gym,asha,owner,trainer,read,context}=fixture()
  asha.trainerId=context(trainer).user.id
  gym.measurements.push({id:id(),memberId:asha.id,weight:82.8,day:today})
  gym.assignments.push({id:id(),memberId:asha.id,trainerId:asha.trainerId,note:'Private chart'})
  assert.equal(read(trainer).b.members.length,1)
  assert.equal(read(trainer).b.measurements.length,1)
  // Exercise the same rollback boundary as the API: rejected removal may not revoke a login.
  await transaction(data=>Object.assign(data,db))
  const invoke=(sid:string,action:string,p:any)=>transaction(data=>dispatch(data,identify(data,sid,gym.id),action,p))
  const trainerView=()=>transaction(data=>view(data,identify(data,trainer,gym.id)).b,true)
  await assert.rejects(invoke(owner,'staff.remove',{id:asha.trainerId,role:'trainer',name:'Trainer'}),/Reassign/)
  assert.equal((await trainerView()).members.length,1)
  await invoke(owner,'training.transfer',{memberIds:[asha.id],trainerId:''})
  const after=await trainerView()
  for(const field of ['members','terms','assignments','measurements'])assert.equal(after[field].length,0)
  await assert.rejects(invoke(trainer,'training.measurement',{memberId:asha.id,day:today,weight:90}),(e:any)=>e.status===403)
  assert.equal(await transaction(data=>data.branches[0].measurements.length,true),1)
})

test('S09/S10: UPI edits require owner reauthentication; rotated QR, expired OTP and revoked member sessions deny private access', () => {
  const {db,gym,north,owner,manager,member,asha,run,read,context}=fixture()
  const upi={enabled:true,handle:'atlas@example',name:'Atlas Club',password}
  forbidden(()=>run(owner,'upi.save',{...upi,password:'wrong'}))
  forbidden(()=>run(manager,'upi.save',upi))
  run(owner,'upi.save',upi)
  assert.equal(gym.upi.enabled,true)
  assert.equal(north.upi.enabled,false)
  const previous=gym.qr.staff
  run(owner,'qr.replace',{key:'staff'})
  assert.notEqual(gym.qr.staff,previous)
  assert.throws(()=>read('',undefined,previous),(err:any)=>err.status===410)
  const publicState=read('',undefined,gym.qr.staff)
  assert.equal(publicState.qr,'staff')
  assert.equal(publicState.b.members,undefined)
  assert.equal(publicState.b.upi,undefined)
  const visitor=context('',undefined,gym.qr.counter)
  const challenge:any=auth(db,'memberRecovery',{mobile:asha.mobile,birth:'21011999'},visitor,'')
  assert.ok(challenge.challenge)
  assert.equal(challenge.sid,undefined)
  assert.equal(view(db,visitor).b.members,undefined)
  db.codes.find((c:any)=>c.key===challenge.challenge).expires=Date.now()-1
  assert.throws(()=>auth(db,'verify',{challenge:challenge.challenge,code:challenge.demoCode,pin:'4821'},visitor,''),/expired/i)
  run(owner,'member.card',{memberId:asha.id})
  assert.equal(read(member).user.role,'public')
  assert.equal(read(member).b,null)
})

test('S09/S22: duplicate member claims and concurrent authorized reviews post one receipt, survive reload and preserve visits', async () => {
  const {db,gym,asha,member,owner,manager,reception,signIn}=fixture()
  const secondManager=signIn('manager',[gym],'atlas',[...roles.manager,'confirm'])
  const bill=gym.bills.find((x:any)=>x.memberId===asha.id)
  gym.upi={enabled:true,name:gym.name,handle:'atlas@example'}
  gym.visits.push({id:id(),memberId:asha.id,date:today,time:'10:07'})
  await transaction(data=>Object.assign(data,db))
  const invoke=(sid:string,action:string,p:any)=>transaction(data=>dispatch(data,identify(data,sid,gym.id),action,p))
  const submit=()=>invoke(member,'portal.claim',{billId:bill.id,amount:100000,reference:'TEST-TRANSFER-1'})
  const [one,two]=await Promise.all([submit(),submit()])
  assert.equal(one.id,two.id)
  const review={id:one.id,confirm:true,checked:true}
  await assert.rejects(invoke(reception,'claim.review',review),(err:any)=>err.status===403)
  await invoke(owner,'claim.review',{id:one.id,confirm:false,reason:'Bank credit not found'})
  await transaction(data=>{
    const b=data.branches[0]
    assert.equal(due(b,b.bills[0]),100000)
    assert.equal(b.payments.length,2)
  },true)
  const corrected=await invoke(member,'portal.claim',{billId:bill.id,amount:100000,reference:'TEST-TRANSFER-2'})
  const results=await Promise.allSettled([manager,secondManager].map(sid=>invoke(sid,'claim.review',{...review,id:corrected.id})))
  assert.equal(results.filter(x=>x.status==='fulfilled').length,1)
  assert.ok(results.some(x=>x.status==='rejected' && x.reason.status===409))
  await transaction(data=>{
    const b=data.branches[0]
    const portal=view(data,identify(data,member,gym.id)).b
    assert.equal(due(b,b.bills[0]),0)
    assert.equal(due(portal,portal.bills[0]),0)
    assert.equal(portal.payments.length,2)
    assert.equal(portal.payments.at(-1).receipt,b.payments.at(-1).receipt)
    assert.equal(b.payments.length,3)
    assert.equal(b.visits.length,1)
    assert.equal(dispatch(data,identify(data,owner,gym.id),'operations.report',report).summary.net,640000)
  },true)
})
