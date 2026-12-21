import test from 'node:test'
import assert from 'node:assert/strict'
import { emptyBranch, type Ctx } from '../src/server/core.ts'
import { supportAction, supportView } from '../src/server/support.ts'

function fixture() {
  const b = emptyBranch('Atlas Club'), other = emptyBranch('North')
  const owner = {id:'owner',role:'owner',name:'Owner',org:'atlas'}
  const operator = {id:'support-a',role:'operator',name:'Support A',org:'platform'}
  const second = {...operator,id:'support-b',name:'Support B'}
  Object.assign(b,{org:owner.org,subscription:{status:'trial',until:'2027-01-10'}})
  b.staff.push({...owner,active:true})
  b.members.push({name:'Private Member',mobile:'9000000009',medical:'Confidential'})
  b.payments.push({amount:987654,reference:'Protected UTR'})
  b.upi.handle='private@bank'
  b.plans.push({status:'active',name:'Private Plan',fee:300000},{status:'retired'})
  b.classes.push({name:'Private Session',coachId:'secret'},{cancelled:true})
  b.jobs.push({kind:'outreach',status:'pending',memberId:'secret'},{kind:'outreach',status:'sent'})
  const db = {users:[owner,operator,second],branches:[b,other]}
  function ctx(account:any,branch:any=null):Ctx {
    return {user:account,account,b:branch,branches:branch?[branch]:[],qr:'',today:'2026-12-27',time:'11:30',now:new Date().toISOString()}
  }
  const own=ctx(owner,b), op=ctx(operator), alt=ctx(second)
  const approval={operatorId:operator.id,approved:true,minutes:15,topic:'Setup'}
  const run=(c:Ctx,action:string,p:any):any=>supportAction(db,c,'support.'+action,p)
  return {db,b,other,own,op,alt,ctx,approval,run}
}
const denied=(f:()=>unknown)=>assert.throws(f,(e:any)=>e.status===403)

test('S15: explicit approval by the branch owner only; validate operator, scope and duration',()=>{
  const {db,b,other,own,op,ctx,approval,run}=fixture()
  assert.equal(supportView(db,own)?.operators?.length,2)
  for(const role of ['manager','reception','trainer','helper','public','member']) {
    const actor=ctx({id:'other',role,permissions:['settings','staff']},b)
    assert.equal(supportView(db,actor),undefined)
    denied(()=>run(actor,'grant',approval))
  }
  denied(()=>run(op,'grant',approval))
  denied(()=>run(own,'grant',{...approval,branch:other.id}))
  denied(()=>run(ctx(own.user,other),'grant',approval))
  for(const invalid of [{minutes:0},{minutes:61},{approved:false},{operatorId:'owner'},{topic:'Arbitrary free text'}])
    assert.throws(()=>run(own,'grant',{...approval,...invalid}))
  assert.equal(b.audit.length,0)
  const grant=run(own,'grant',approval)
  assert.equal(grant.expires-b.supportGrants[0].created,15*60000)
  assert.throws(()=>run(own,'grant',approval),(e:any)=>e.status===409)
  assert.equal(b.supportGrants.length,1)
  assert.equal(other.supportGrants,undefined)
})

test('S15/S20: only the selected operator sees an approved branch; every read is audited and tightly projected',()=>{
  const {db,b,other,own,op,alt,approval,run}=fixture()
  const {id}=run(own,'grant',approval)
  const p={branch:b.id,id}
  const list=supportView(db,op)
  assert.deepEqual(list?.grants.map((g:any)=>g.branch),[b.id])
  assert.equal(JSON.stringify(list).includes('diagnostics'),false)
  assert.deepEqual(supportView(db,alt)?.grants,[])
  denied(()=>run(alt,'inspect',p))
  denied(()=>run(own,'inspect',p))
  denied(()=>run(op,'inspect',{...p,branch:other.id}))
  denied(()=>run(op,'inspect',{...p,id:'not-approved'}))
  const result=run(op,'inspect',p)
  assert.deepEqual(result.diagnostics,{activePlans:1,scheduledClasses:1,pendingReminders:1,hoursConfigured:true,checkInEnabled:true,qrConfigured:true})
  assert.doesNotMatch(JSON.stringify(result),/Private|987654|9000000009|Confidential|Protected UTR|private@bank|secret/)
  run(op,'inspect',p)
  assert.equal(b.supportGrants[0].reads,2)
  assert.deepEqual(b.audit.map((a:any)=>[a.action,a.actor,a.target]),[
    ['support.grant',own.user.id,id],['support.inspect',op.user.id,id],['support.inspect',op.user.id,id]
  ])
  assert.equal(b.staff.length,1)
  assert.equal(other.audit.length,0)
  assert.equal(op.b,null)
})

test('S15: revocation and expiry deny subsequent inspections, even after reapproval',()=>{
  const {db,b,own,op,approval,run}=fixture()
  const first=run(own,'grant',approval)
  const old={branch:b.id,id:first.id}
  denied(()=>run(op,'revoke',old))
  run(own,'revoke',old)
  assert.equal(b.audit.at(-1).action,'support.revoke')
  assert.deepEqual(supportView(db,op)?.grants,[])
  denied(()=>run(op,'inspect',old))
  const second=run(own,'grant',{...approval,minutes:30})
  assert.notEqual(first.id,second.id)
  denied(()=>run(op,'inspect',old))
  const grant=b.supportGrants.at(-1)
  grant.created=Date.now()-1800000
  grant.expires=grant.created+1800000
  denied(()=>run(op,'inspect',{branch:b.id,id:second.id}))
  assert.deepEqual(supportView(db,op)?.grants,[])
  assert.equal(supportView(db,own)?.grants.length,2)
  assert.equal(grant.reads,0)
})
