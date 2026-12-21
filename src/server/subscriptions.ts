import {createHmac,timingSafeEqual} from 'node:crypto'
import {z} from 'zod'
import {assert,addDays,local,id,str} from './core.ts'

// A private integration boundary. Only a configured billing gateway can post events.
// The provider-specific gateway must authenticate the upstream order and payment.
const eventSchema=z.strictObject({
 eventId:z.string().trim().min(1).max(128),branchId:z.uuid(),orderId:z.uuid(),
 type:z.enum(['order.paid','order.failed']),amount:z.number().int().positive(),
 currency:z.literal('INR'),reference:z.string().trim().min(1).max(120)
})
export type BillingEvent=z.infer<typeof eventSchema>
export function verifyEvent(raw:Buffer,timestamp:string,signature:string,secret:string):BillingEvent{
 assert(secret&&Buffer.byteLength(secret)>=32,'Billing gateway disabled.',503)
 assert(Buffer.isBuffer(raw)&&/^\d{10}$/.test(timestamp)&&Math.abs(Date.now()/1000-Number(timestamp))<=300,'Invalid callback time.',401)
 const expected=createHmac('sha256',secret).update(timestamp+'.').update(raw).digest()
 assert(/^[0-9a-f]{64}$/.test(signature)&&timingSafeEqual(expected,Buffer.from(signature,'hex')),'Invalid callback signature.',401)
 let parsed
 try{parsed=JSON.parse(raw.toString('utf8'))}catch{assert(false,'Malformed callback body.')}
 const event=eventSchema.safeParse(parsed)
 if(!event.success)throw Object.assign(Error('Invalid billing event.'),{status:400})
 return event.data
}
export function activateOrder(db:any,b:any,order:any,reference:string,actor:string,action:string){
 assert(order&&order.status==='pending','Order unavailable.',409)
 const ref=str(reference,120,true)
 if(action!=='subscription.demo')assert(!db.branches.some((x:any)=>x.orders.some((r:any)=>r.status==='paid'&&r.reference===ref)),'Software payment already applied.',409)
 const day=local(b).today,last=b.subscription.until>=day?b.subscription.until:addDays(day,-1)
 Object.assign(order,{status:'paid',actor,date:day,reference:ref})
 b.subscription={status:'active',grace:db.policy.grace,until:addDays(last,order.days)}
 b.audit.push({id:id(),action,actor,now:new Date().toISOString(),orderId:order.id})
}
export function applyEvent(db:any,event:BillingEvent){
 const b=db.branches.find((x:any)=>x.id===event.branchId)
 const order=b?.orders.find((x:any)=>x.id===event.orderId)
 assert(order&&order.fee===event.amount,'Order and amount must match.',409)
 const duplicate=db.branches.flatMap((x:any)=>x.orders).find((x:any)=>x.eventId===event.eventId)
 if(duplicate){
  assert(duplicate===order&&order.reference===event.reference&&event.type==='order.'+order.status,'Conflicting billing event.',409)
  return {duplicate:true}
 }
 assert(order.status==='pending','Order already processed.',409)
 if(event.type==='order.paid')activateOrder(db,b,order,event.reference,'billing-gateway','order.paid')
 else{
  Object.assign(order,{status:'failed',reference:event.reference})
  b.audit.push({id:id(),action:'order.failed',actor:'billing-gateway',now:new Date().toISOString(),orderId:order.id})
 }
 order.eventId=event.eventId
 return {duplicate:false}
}
