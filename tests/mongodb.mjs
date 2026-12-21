// Starts an ephemeral, loopback-only, single-node replica set, never a supplied database.
import {MongoMemoryReplSet} from 'mongodb-memory-server-core'
import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join,resolve} from 'node:path'
import assert from 'node:assert/strict'
process.env.DATA_DIR=mkdtempSync(join(tmpdir(),'gymsync-mongo-'))
process.env.DEMO='true'
process.env.NODE_ENV='test'
const replica=await MongoMemoryReplSet.create({binary:{downloadDir:resolve('.cache/mongodb')},replSet:{count:1,ip:'127.0.0.1',storageEngine:'wiredTiger'}})
let close
try {
 process.env.MONGODB_URI=replica.getUri('gymsync_test')
 const db=await import('../src/server/store.ts')
 close=db.close
 const {populate,dispatch}=await import('../src/server/service.ts')
 const {local,due}=await import('../src/server/core.ts')
 await db.transaction(populate)
 const run=(fn,read=false)=>db.transaction(state=>{
   const b=state.branches[0]
   return fn(state,{b,user:b.staff[0],qr:'',branches:[b],...local(b)})
 },read)
 const initial=await run((s,c)=>({people:c.b.members.length,claim:c.b.claims[0],payments:c.b.payments.length}),true)
 assert.equal(initial.people,148)
 const verify=()=>run((s,c)=>dispatch(s,c,'claim.review',{id:initial.claim.id,checked:true,confirm:true}))
 const attempts=await Promise.allSettled([verify(),verify()])
 assert.equal(attempts.filter(a=>a.status==='fulfilled').length,1)
 assert.equal(attempts.find(a=>a.status==='rejected').reason.status,409)
 await assert.rejects(run((s,c)=>{c.b.members=[];throw Error('abort transaction')}),/abort transaction/)
 await run((s,c)=>{
   const b=c.b
   assert.equal(b.members.length,148)
   assert.equal(b.payments.length,initial.payments+1)
   assert.equal(due(b,b.bills.find(x=>x.id===initial.claim.billId)),0)
   assert.equal(new Set(b.payments.map(p=>p.receipt)).size,b.payments.length)
   assert.equal(b.claims[0].status,'confirmed')
 },true)
 console.log('PASS MongoDB replica: indexed records, rollback, concurrent UPI confirmation, receipt and durable balance')
} finally {
 await close?.()
 await replica.stop()
}
