import {test} from 'node:test'
import assert from 'node:assert/strict'
import {retain,setRetention} from '../src/server/retention.ts'
import {emptyBranch} from '../src/server/core.ts'
test('S20 · opt-in retention limits old private details without erasing active records or cash history',()=>{
 const b=emptyBranch('Atlas'),c:any={b,now:'2026-12-27T10:00:00Z',user:{role:'manager'}}
 b.members.push({id:'1',medical:'Private',photo:'x',pinHash:'test',left:'2026-10-01'},{id:'2',medical:'Active',left:''})
 b.requests.push({id:'r',status:'pending',date:'2026-01-01',photo:'retain'},{id:'old',status:'rejected',date:'2026-01-01',photo:'remove'})
 b.payments.push({id:'payment',amount:10000,memberId:'1'})
 assert.equal(retain(b,'2026-12-27',c.now),0)
 assert.throws(()=>setRetention(c,{days:30,confirmed:true}),/owners/)
 c.user.role='owner'
 assert.throws(()=>setRetention(c,{days:30}),/Confirm/)
 setRetention(c,{days:30,confirmed:true})
 assert.equal(retain(b,'2026-12-27',c.now),2)
 assert.equal(retain(b,'2026-12-27',c.now),0)
 assert.equal(b.members[0].medical,undefined);assert.equal(b.members[0].pinHash,undefined)
 assert.equal(b.members[1].medical,'Active')
 assert.equal(b.requests[0].photo,'retain');assert.equal(b.requests[1].photo,undefined)
 assert.equal(b.payments[0].amount,10000);assert.equal(b.audit.length,1)
})
