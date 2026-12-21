import {randomInt} from 'node:crypto'
import {transferTrainer} from './training.ts'
import bcrypt from 'bcryptjs'
import {id,amount,assert,can,requireAccess,phone,str,date,addDays,diff,current,due,record,type Ctx} from './core.ts'
export function issuePin(m:any){
 const pin=String(randomInt(1000,10000)); m.pinHash=bcrypt.hashSync(pin,10);m.pinExpiry=Date.now()+30*60000;m.mustChange=true;m.version=(m.version||0)+1;return pin
}
export function postPayment(c:Ctx,bill:any,p:any){
 const {b,today,time}=c, kind=p.kind||'payment', value=amount(Math.abs(p.amount)), remaining=due(b,bill)
 assert(bill&&!bill.void&&b.bills.some((x:any)=>x.id===bill.id)&&value>0,'Invalid bill or amount.')
 assert(['payment','refund','reversal'].includes(kind)&&['Cash','UPI','Card','Bank'].includes(p.method),'Check payment type and method.')
 const when=date(p.date||today);assert(when<=today&&when>=bill.date,'Payment date must be on or after billing and no later than today.')
 const reference=str(p.reference,100)
 if(kind==='payment'){
  assert(p.amount>0&&value<=remaining,'Payment exceeds the outstanding balance.',409)
  assert(!reference||!b.payments.some((x:any)=>x.method===p.method&&x.reference?.toLowerCase()===reference.toLowerCase()&&x.amount>0),'Duplicate transaction reference. Review the original payment.',409)
 }else{
  const original=b.payments.find((x:any)=>x.id===p.originalId&&x.billId===bill.id&&x.amount>0)
  assert(original&&value<=original.amount+b.payments.filter((x:any)=>x.originalId===p.originalId).reduce((s:number,x:any)=>s+x.amount,0)&&value<=bill.total-remaining,'Cannot reverse more than the original payment.',409)
  assert(str(p.note,500,true),'Give a reason.')
 }
 const payment={id:id(),kind,originalId:p.originalId||'',billId:bill.id,memberId:bill.memberId,amount:kind==='payment'?value:-value,date:when,time,method:p.method,reference,note:str(p.note,500),receipt:'GS-'+String(++b.receiptSeq).padStart(5,'0'),prior:bill.total-remaining,remaining:remaining+(kind==='payment'?-value:value),actor:c.user.name,identity:{name:b.name,address:b.address,city:b.city,phone:b.phone,gst:b.gst},person:undefined as any}
 const m=b.members.find((m:any)=>m.id===bill.memberId);if(m)payment.person={name:m.name,mobile:m.mobile,number:m.number}
 b.payments.push(payment);return payment
}
function memberFields(c:Ctx,p:any,m:any){
 const {b}=c;const mobile=phone(p.mobile)
 assert(!b.members.some((x:any)=>x.id!==m.id&&x.mobile===mobile),'A member already uses this mobile. Open their existing profile.',409)
 if(p.trainerId)assert(b.staff.some((x:any)=>x.id===p.trainerId&&x.role==='trainer'&&x.active),'Choose an active trainer.')
 if(p.birth)assert(date(p.birth)<=c.today,'Birth date cannot be in the future.')
 if(p.email)assert(/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(p.email),'Enter a valid email.')
 if(m.mobile&&(m.mobile!==mobile||('email' in p&&m.email!==p.email))){m.version=(m.version||0)+1;m.card=id()}
 m.name=str(p.name,100,true);m.mobile=mobile
 for(const k of ['email','birth','gender','address','emergency','goal','trainerId'])if(k in p)m[k]=str(p[k],350)
 if(p.photo!==undefined){assert(!p.photo||/^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(p.photo)&&p.photo.length<700000,'Invalid or oversized photo.');m.photo=p.photo}
 if('medical' in p&&!p.medical&&c.user.role==='owner'){delete m.medical;delete m.consent}
 if(p.medical){assert(p.consent,'Health notes require explicit consent.');m.medical=str(p.medical,1200);m.consent=c.now}
 if('whatsapp' in p)m.whatsapp=!!p.whatsapp
}
export function admit(c:Ctx,p:any){
 const {b,today}=c;let number
 do{number='M'+String(++b.memberSeq).padStart(4,'0')}while(b.members.some((x:any)=>x.number===number))
 const m:any={id:id(),number,card:id(),joined:date(p.joined||today),left:'',reminders:false,whatsapp:false}
 assert(m.joined<=today,'Registration cannot be in the future.');memberFields(c,p,m)
 if(p.referrer){const ref=b.members.find((x:any)=>x.number===p.referrer||x.mobile===String(p.referrer).replace(/^\+?91(?=\d{10}$)/,''));assert(ref,'Referrer not found.');m.referrerId=ref.id}
 const pin=p.seed?undefined:issuePin(m);b.members.push(m)
 const sale=p.planId?sell(c,m,p):{}
 return {memberId:m.id,pin,...sale}
}
export function sell(c:Ctx,m:any,p:any){
 const {b,today}=c, plan=p.quote||b.plans.find((x:any)=>x.id===p.planId&&x.status==='active')
 assert(plan&&!m.left,'Choose an available plan and an active member.')
 const prior=b.terms.filter((t:any)=>t.memberId===m.id&&t.type===plan.type&&!t.cancelled).sort((a:any,z:any)=>z.end.localeCompare(a.end))[0]
 const start=date(p.start||(prior?.end>=today?addDays(prior.end,1):today)),end=addDays(start,plan.days-1)
 assert(!b.terms.some((t:any)=>t.memberId===m.id&&t.type===plan.type&&t.start<=end&&t.end>=start&&(!t.cancelled||t.cancelled>start)),'These dates overlap an existing membership.',409)
 const trainerId=p.trainerId||m.trainerId||''
 if(plan.type==='PT'){assert(b.staff.some((x:any)=>x.id===trainerId&&x.active&&x.role==='trainer'),'Assign an active trainer for this PT pack.');m.trainerId=trainerId}
 const joining=b.terms.some((t:any)=>t.memberId===m.id)?0:amount(plan.joining),fee=amount(plan.fee),discount=amount(p.discount??0)
 assert(discount<=fee+joining,'Discount exceeds the price.')
 const tax=amount(Math.round((fee+joining-discount)*(p.taxRate??b.tax)/100)),total=amount(fee+joining-discount+tax)
 const term={...plan,id:id(),planId:plan.id,memberId:m.id,billId:id(),start,end,joining,trainerId,freezes:[],sold:today}
 const bill={id:term.billId,memberId:m.id,termId:term.id,category:term.type,title:term.name,date:today,start,end,fee,joining,discount,tax,total}
 b.terms.push(term);b.bills.push(bill)
 const payment=amount(p.amount??0)?postPayment(c,bill,p):null
 return {billId:bill.id,paymentId:payment?.id,termId:term.id}
}
function adjust(c:Ctx,t:any,delta:number){
 const old=t.end;t.end=addDays(t.end,delta);assert(t.end>=t.start,'Term cannot end before its start.')
 let next=addDays(t.end,1)
 for(const x of c.b.terms.filter((x:any)=>x.memberId===t.memberId&&x.type===t.type&&!x.cancelled&&x.start>old).sort((a:any,b:any)=>a.start.localeCompare(b.start))){
  if(x.start>=next&&delta>0)break
  if(delta<0&&x.start!==addDays(next,-delta))break
  x.end=addDays(next,diff(x.end,x.start));x.start=next;next=addDays(x.end,1)
 }
}
export function ledgerAction(c:Ctx,a:string,p:any){
 const {b,today,user}=c
 const m=b.members.find((x:any)=>x.id===p.memberId)
 if(a==='plan.save'){
  requireAccess(c,'plans.edit')
  const plan=p.id?b.plans.find((x:any)=>x.id===p.id):{id:id()}
  assert(plan&&['Gym','PT'].includes(p.type)&&['draft','active','hidden','retired'].includes(p.status),'Check plan type and status.')
  assert([p.days,p.freeze,p.sessions].every(x=>Number.isInteger(x)&&x>=0&&x<=3650)&&p.days>0&&p.freeze<=p.days&&(p.type!=='PT'||p.sessions>0),'Check duration, freeze days and PT credits.')
  Object.assign(plan,{name:str(p.name,90,true),days:p.days,type:p.type,fee:amount(p.fee),joining:amount(p.joining),freeze:p.freeze,sessions:p.type==='Gym'?0:p.sessions,online:!!p.online,renew:!!p.renew,status:p.status})
  if(!p.id)b.plans.push(plan);return {id:plan.id}
 }
 if(a==='plan.delete'){requireAccess(c,'plans.edit');assert(b.plans.some((x:any)=>x.id===p.id&&x.status==='draft')&&!b.terms.some((x:any)=>x.planId===p.id),'Only unused drafts can be deleted.');b.plans=b.plans.filter((x:any)=>x.id!==p.id);return {}}
 if(a==='admit'||a==='sell'){
  requireAccess(c,'members.edit');if(p.planId)requireAccess(c,'billing.edit')
  assert(!p.discount||can(user,'plans.edit'),'A manager must approve discounts.',403)
  const clean={...p,quote:undefined,taxRate:undefined,seed:false,kind:'payment',originalId:undefined}
  if(a==='admit'){assert(p.planId||!p.amount,'Choose a plan before collecting.');return admit(c,clean)}
  assert(m,'Member not found.',404);assert(p.planId,'Select a plan.');return sell(c,m,clean)
 }
 if(a.startsWith('member.')){
  requireAccess(c,'members.edit');assert(m,'Member not found.',404)
  if(a==='member.edit'){if(p.medical!==undefined)assert(user.role==='owner','Health notes are restricted.',403);if('trainerId' in p&&p.trainerId!==(m.trainerId||'')){requireAccess(c,'clients.edit');transferTrainer(c,m,p.trainerId)}memberFields(c,p,m)}
  else if(a==='member.leave'){m.left=date(p.date||today);assert(m.left<=today,'Enter an effective date through today.');record(c,m.id,'Left gym',str(p.reason,350,true))}
  else if(a==='member.return'){m.left='';delete m.privateDetailsRemoved;record(c,m.id,'Reactivated')}
  else if(a==='member.pin')return {pin:issuePin(m)}
  else if(a==='member.card'){m.card=id();m.version=(m.version||0)+1}
  else if(a==='member.anonymize'){assert(user.role==='owner'&&m.left,'Only an owner may anonymize a departed member.',403);assert(!b.bills.some((x:any)=>x.memberId===m.id&&due(b,x)>0),'Resolve outstanding balances first.');Object.assign(m,{name:'Removed member',mobile:'',email:'',birth:'',goal:'',address:'',medical:'',photo:'',emergency:'',pinHash:'',card:id(),version:(m.version||0)+1});for(const x of b.payments)if(x.memberId===m.id)delete x.person}
  else return
  return {}
 }
 if(a==='collect'){
  requireAccess(c,'billing.edit');const bill=b.bills.find((x:any)=>x.id===p.billId)
  return {paymentId:postPayment(c,bill,{...p,kind:'payment',originalId:undefined}).id}
 }
 if(a==='reverse'||a==='refund'){
  requireAccess(c,'reverse');const old=b.payments.find((x:any)=>x.id===p.id);assert(old&&old.amount>0,'Payment not found.')
  const bill=b.bills.find((x:any)=>x.id===old.billId);assert(bill.category!=='Shop','Return shop purchases at the counter.')
  return {paymentId:postPayment(c,bill,{kind:a==='refund'?'refund':'reversal',amount:a==='refund'?amount(p.amount):old.amount,originalId:old.id,method:old.method,note:str(p.reason,500,true)}).id}
 }
 if(a==='term'){
  requireAccess(c,'plans.edit')
  const t=b.terms.find((x:any)=>x.id===p.termId);assert(t&&!t.cancelled,'Term unavailable.')
  const reason=str(p.reason,350,true),day=date(p.date||today)
  if(p.mode==='Freeze'){
   assert(day>=today&&day>=t.start&&day<=t.end&&(!t.frozenUntil||t.frozenUntil<day),'Check freeze dates.')
   const days=diff(date(p.until),day)+1
   assert(days>0&&days+t.freezes.reduce((n:number,x:any)=>n+x.days,0)<=t.freeze,'Freeze allowance exceeded.')
   t.freezes.push({from:day,until:p.until,days,reason});t.frozenFrom=day;t.frozenUntil=p.until;adjust(c,t,days)
  }else if(p.mode==='Resume'){
   const f=t.freezes.at(-1);assert(f&&!f.resumed&&day>=f.from&&day<=f.until&&day>=today,'Not within the active freeze.')
   const actual=diff(day,f.from);adjust(c,t,actual-f.days);f.resumed=day;f.days=actual;f.until=t.frozenUntil=addDays(day,-1)
  }else if(p.mode==='Adjust'){assert(Number.isInteger(p.days)&&p.days&&Math.abs(p.days)<=365,'Enter a nonzero adjustment of up to 365 days.');adjust(c,t,p.days)}
  else if(p.mode==='Cancel'){assert(day>=today&&day<=t.end,'Choose a valid cancellation date.');t.cancelled=day;t.decision=str(p.decision,100,true)}
  else assert(false,'Unknown term operation.')
  record(c,t.memberId,p.mode+' · '+t.name,reason+' · '+day);return {}
 }
}
