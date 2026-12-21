import test from 'node:test'
import assert from 'node:assert/strict'
import {createHmac, randomUUID} from 'node:crypto'
import {emptyBranch} from '../src/server/core.ts'
import {verifyEvent,applyEvent} from '../src/server/subscriptions.ts'

test('S04/S20 · authenticated software events activate the quoted branch once and never post gym receipts',()=>{
 const a=emptyBranch('First'), b=emptyBranch('Second'),db={branches:[a,b],policy:{grace:2}}
 b.demoDate='2026-12-27';b.subscription={status:'pending',until:''}
 const order={id:randomUUID(),status:'pending',days:30,fee:149900}
 b.orders.push(order)
 const event={branchId:b.id,orderId:order.id,amount:149900,currency:'INR',reference:'software-01',eventId:randomUUID(),type:'order.paid'}
 const secret=randomUUID(),raw=Buffer.from(JSON.stringify(event)),stamp=String(Math.floor(Date.now()/1000))
 const mac=createHmac('sha256',secret).update(stamp+'.').update(raw).digest('hex')
 assert.throws(()=>verifyEvent(raw,stamp,'00'.repeat(32),secret),/signature/)
 assert.throws(()=>verifyEvent(raw,'1000000000',mac,secret),/time/)
 const input=verifyEvent(raw,stamp,mac,secret)
 assert.throws(()=>applyEvent(db,{...input,amount:100}),/amount/)
 assert.throws(()=>applyEvent(db,{...input,branchId:a.id}),/amount/)
 assert.deepEqual(applyEvent(db,input),{duplicate:false})
 assert.deepEqual(applyEvent(db,input),{duplicate:true})
 assert.equal(b.subscription.until,'2027-01-25')
 assert.equal(a.subscription,undefined)
 assert.equal(b.payments.length,0)
 assert.equal(b.audit.length,1)
 assert.throws(()=>applyEvent(db,{...input,eventId:randomUUID()}),/processed/)
 const later={...order,id:randomUUID(),eventId:undefined,status:'pending'}
 b.orders.push(later)
 assert.throws(()=>applyEvent(db,{...input,orderId:later.id,eventId:randomUUID()}),/already applied/)
 applyEvent(db,{...input,orderId:later.id,eventId:randomUUID(),type:'order.failed',reference:'software-02'})
 assert.equal(later.status,'failed')
 assert.equal(b.subscription.until,'2027-01-25')
})
