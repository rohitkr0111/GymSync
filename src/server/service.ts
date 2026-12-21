import {assert,can,requireAccess,id,str,amount,due,active,local,addDays,roles,starterPlans,access,type Ctx} from './core.ts'
import {postPayment,ledgerAction,sell} from './ledger.ts'
import {branchesFor,setup} from './auth.ts'
import {growthAction,applyReferral,refreshReminders,renewalDiscount,seedGrowth} from './growth.ts'
import {trainingAction,seedTraining} from './training.ts'
import {operationsAction} from './operations.ts'
import {setRetention} from './retention.ts'
import {supportAction,supportView} from './support.ts'
import {seed} from './seed.ts'
import {demo} from './store.ts'

export function populate(db:any){
 const b=seed(db);if(!b)return
 const t={...b.plans[4],id:id(),planId:b.plans[4].id,memberId:b.members[0].id,start:b.demoDate,end:addDays(b.demoDate,29),trainerId:b.staff[3].id,freezes:[],billId:id()}
 b.terms.push(t)
 const bill={id:t.billId,memberId:t.memberId,termId:t.id,title:t.name,category:'PT',date:addDays(b.demoDate,-14),fee:t.fee,total:t.fee,tax:0,discount:0,joining:0}
 b.bills.push(bill);postPayment({b,user:b.staff[0],...local(b),qr:'',branches:[b]},bill,{amount:t.fee,method:'Bank',date:bill.date})
 seedGrowth(b,b.demoDate);seedTraining(b,b.demoDate)
 refreshReminders({b,user:b.staff[0],...local(b),qr:'',branches:[b]})
}
function portalAction(c:Ctx,a:string,p:any){
 const {b,user,today,time}=c,member=b.members.find((x:any)=>x.id===user.memberId)
 if(a==='claim.review'||a==='renew.review'){
  requireAccess(c,'confirm')
  const r=(a==='claim.review'?b.claims:b.renewals).find((x:any)=>x.id===p.id)
  assert(r&&r.status==='pending','Already reviewed or unavailable.',409)
  r.actor=user.id;r.reviewed=c.now
  if(!p.confirm){r.status='rejected';r.reason=str(p.reason,300,true);return {}}
  assert(p.checked===true,'Check the bank or desk request first.')
  const m=b.members.find((x:any)=>x.id===r.memberId);assert(m,'Member not found.')
  r.status='confirmed'
  if(a==='renew.review')return sell(c,m,{quote:r.plan,planId:r.plan.id,discount:r.discount,taxRate:r.tax,amount:r.method==='UPI'?r.total:0,method:r.method,reference:r.reference})
  const bill=b.bills.find((x:any)=>x.id===r.billId&&x.memberId===m.id)
  assert(bill,'Bill not found.')
  const payment=postPayment(c,bill,{amount:r.amount,method:'UPI',reference:r.reference})
  r.paymentId=payment.id;return {paymentId:payment.id}
 }
 if(!a.startsWith('portal.'))return
 assert(user.role==='member'&&member,'Verified member sign-in required.',403)
 const memberId=member.id
 if(a==='portal.claim'){
  const bill=b.bills.find((x:any)=>x.id===p.billId&&x.memberId===memberId)
  assert(b.upi.enabled&&bill&&amount(p.amount)>0&&p.amount<=due(b,bill),'Check your balance and the branch UPI account.')
  const previous=b.claims.find((x:any)=>x.billId===bill.id&&x.status==='pending')
  if(previous)return {id:previous.id}
  const claim={id:id(),memberId,billId:bill.id,date:today,time,payee:{...b.upi},amount:p.amount,reference:str(p.reference,100),status:'pending'}
  b.claims.push(claim);return {id:claim.id}
 }
 if(a==='portal.renew'){
  const plan=b.plans.find((x:any)=>x.id===p.planId&&x.status==='active'&&x.renew)
  assert(b.terms.some((t:any)=>t.memberId===memberId)&&plan&&(!member.left)&&(plan.type!=='PT'||member.trainerId),'Ask reception to help with this renewal.')
  assert(!b.renewals.some((r:any)=>r.memberId===memberId&&r.status==='pending'&&r.plan.type===plan.type),'Renewal already awaiting review.',409)
  const discount=renewalDiscount(b,memberId,plan,today),subtotal=plan.fee-discount,total=subtotal+Math.round(subtotal*b.tax/100)
  assert(p.total===total,'Your quote changed. Refresh to see the current total.',409)
  assert(p.method==='Desk'||p.method==='UPI'&&b.upi.enabled,'UPI is unavailable.')
  b.renewals.push({memberId,id:id(),plan:{...plan},discount,tax:b.tax,total,method:p.method,reference:str(p.reference,100),payee:{...b.upi},date:today,time,status:'pending'});return {}
 }
 if(a==='portal.reminders'){member.reminders=!!p.enabled;return {}}
 if(a==='portal.feedback'){assert([1,2,3,4,5].includes(p.rating),'Choose a rating.');b.feedback.push({id:id(),date:today,memberId,rating:p.rating,note:str(p.note,700)});return {}}
}
export function dispatch(db:any,c:Ctx,a:string,p:any){
 if(a.startsWith('support.'))return supportAction(db,c,a,p)
 const {b,user}=c
 if(a.startsWith('operator.')||a==='branch.add'||a==='branch.switch'||a.startsWith('subscription.')){
  assert(user.role!=='public'&&user.role!=='member','Staff sign-in required.',403);if(a.startsWith('subscription.'))assert(b,'Branch required.',403);return setup(db,c,a,p)
 }
 assert(b,'Select a branch.',403)
 assert(active(b,c.today)||a==='operations.report'&&can(user,'export'),'Activate this branch first.',403)
 if(user.role==='public')assert(['growth.apply','growth.trial'].includes(a)&&['join','counter'].includes(c.qr),'Sign in to continue.',403)
 if(p.fileId)assert(db.files.some((x:any)=>x.id===p.fileId&&x.branchId===b.id),'Private file unavailable.',403)
 const result:any=a==='retention.save'?setRetention(c,p):a.startsWith('operations.')?operationsAction(c,a,p):a.startsWith('training.')?trainingAction(c,a,p):a.startsWith('growth.')?growthAction(c,a,p):setup(db,c,a,p)??ledgerAction(c,a,p)??portalAction(c,a,p)
 assert(result!==undefined,'Unknown operation.',404)
 if(result?.memberId||result?.paymentId||a==='sell'){
  const memberId=result.memberId||b.payments.find((x:any)=>x.id===result.paymentId)?.memberId||p.memberId
  const m=b.members.find((x:any)=>x.id===memberId);if(m)applyReferral(c,m)
 }
 if(!['operations.report','operations.previewImport','operations.previewPay','operations.code'].includes(a)){
  b.audit.push({id:id(),actor:user.id,action:a,now:c.now,target:p.id||p.memberId||p.termId||result?.memberId||'',reason:typeof p.reason==='string'?p.reason.slice(0,350):''})
  refreshReminders(c)
 }
 return result
}
const pick=(o:any,keys:string)=>Object.fromEntries(keys.split(' ').map(k=>[k,o[k]]))
export function view(db:any,c:Ctx){
 const {user,b,qr,today,time}=c
 const base:any={demo,user,today,time,qr,branches:[],b:null,support:supportView(db,c)}
 if(user.role==='operator')return {...base,policy:db.policy,branches:db.branches.map((x:any)=>pick(x,'id name city subscription orders'))}
 if(c.account&&user.role!=='public'&&user.role!=='member')base.branches=branchesFor(db,c.account).map((x:any)=>pick(x,'id name address phone city subscription'))
 if(!b)return base
 const allow=(key:string)=>can(user,key),self=user.role==='member',isPublic=user.role==='public',owner=user.role==='owner'
 const data=pick(b,'id name email address city phone description logo hours holidays timezone locale dial instagram facebook youtube group whatsapp review tax demoDate demo')
 base.b=data;base.active=active(b,today)
 if(!base.active){
  if(isPublic||self)return base
  // The expired workspace can switch branches, settle subscriptions and request
  // a permitted report. None of these needs the daily operating records.
  Object.assign(data,{subscription:b.subscription,settings:{},members:[],claims:[],renewals:[],requests:[]})
  if(owner){data.orders=b.orders;base.policy=pick(db.policy,'tiers warning grace')}
  return base
 }
 if(!self&&!isPublic){
  Object.assign(data,pick(b,'subscription gst provider printed'))
  if(owner){data.orders=b.orders;base.policy=pick(db.policy,'tiers warning grace');base.roles=roles;base.access=access}
  if(allow('plans'))base.starterPlans=starterPlans
  if(qr==='card'&&allow('members'))base.cardId=c.cardId
 }
 data.publicCharts=b.publicCharts;data.settings={offer:b.settings.offer,selfCheckin:b.settings.selfCheckin}
 data.plans=b.plans.filter((x:any)=>!isPublic&&!self||x.status==='active'&&(self?x.renew:x.online))
 if(isPublic){
  if(['counter','join'].includes(qr))data.upi=b.upi;else data.plans=[]
  if(qr!=='fitness'&&!['counter','join'].includes(qr))data.publicCharts=[]
  return base
 }
 const coach=allow('clients'),all=allow('members')||allow('billing')||allow('confirm')||allow('reminders'),financial=allow('billing')||allow('confirm')||allow('reports')
 if(!self)data.settings={...b.settings};if(!owner)delete data.settings.lastSummary
 if(!self&&!['members','plans','billing','inquiries','clients','reminders','imports'].some(allow))data.plans=[]
 data.upi=self||allow('billing')||allow('settings')?b.upi:{enabled:false}
 data.qr=allow('settings')?b.qr:{counter:b.qr.counter,fitness:b.qr.fitness,join:b.qr.join}
 data.staff=b.staff.filter((x:any)=>!x.removed&&(allow('staff')||allow('payroll')||x.role==='trainer'||x.id===user.id||allow('inquiries'))).map((x:any)=>allow('staff')?x:pick(x,'id name active role'))
 data.members=b.members.filter((x:any)=>all||x.id===user.memberId||coach&&x.trainerId===user.id||allow('classes')||allow('shop')||allow('checkin')).map((x:any)=>{
  const {pinHash,pinExpiry,version,mustChange,medical,consent,card,...m}=x
  if(!all&&!self&&!(coach&&m.trainerId===user.id))return pick(x,'id name number trainerId')
  if(allow('members')||self)m.card=card
  if(owner||self){m.medical=medical;m.consent=consent}
  return m
 })
 const subset=new Set(data.members.map((x:any)=>x.id))
 for(const k of ['terms','visits','events','assignments','measurements','appointments','reservations','notices','claims','renewals','bills','payments']){
  data[k]=b[k].filter((x:any)=>{
   if(self)return x.memberId===user.memberId
   if(['claims','renewals'].includes(k))return allow('confirm')
   if(['bills','payments'].includes(k))return financial||allow('reminders')||allow('shop')&&b.bills.some((y:any)=>y.id===(x.billId||x.id)&&y.category==='Shop')
   if(['assignments','measurements','appointments','notices'].includes(k))return owner||coach&&subset.has(x.memberId)&&b.members.find((m:any)=>m.id===x.memberId)?.trainerId===user.id&&(!x.trainerId||x.trainerId===user.id)||user.role==='manager'&&allow('members')
   if(k==='reservations')return allow('classes')
   return subset.has(x.memberId)
  })
 }
 data.terms=data.terms.map((t:any)=>t.type==='PT'?{...t,used:b.appointments.filter((a:any)=>a.termId===t.id&&a.status==='completed').length}:t);data.sessionsThisMonth=b.appointments.filter((a:any)=>a.trainerId===user.id&&a.status==='completed'&&a.day.slice(0,7)===today.slice(0,7)).length
 if(!financial&&!self&&!allow('reminders'))data.terms=data.terms.map((x:any)=>({...x,fee:undefined,joining:undefined}))
 data.classes=allow('classes')||self||coach?b.classes:[]
 data.charts=allow('charts')?b.charts.filter((x:any)=>user.role!=='trainer'||x.authorId===user.id):[]
 data.jobs=allow('reminders')?b.jobs:self?b.jobs.filter((x:any)=>x.memberId===user.memberId&&x.channel==='phone'&&x.status==='pending').map((x:any)=>pick(x,'id date termId offset channel memberId')):[]
 data.leads=allow('inquiries')?b.leads:[]
 data.requests=allow('inquiries')?b.requests.map(({medical,...r}:any)=>owner?{...r,medical}:r):[]
 for(const key of ['shifts','punches','attendance','payruns']){
  const personal=allow(key==='payruns'?'ownSalary':'own')
  data[key]=b[key].filter((x:any)=>allow('payroll')||personal&&x.staffId===user.id)
 }
 if(!allow('payroll')&&!allow('ownSalary'))data.shifts=data.shifts.map((x:any)=>pick(x,'id staffId joined left effective start end off'))
 data.imports=allow('imports')?b.imports.map(({keys,...x}:any)=>x):[]
 data.expenses=allow('expenses')?b.expenses:[]
 data.products=allow('shop')?b.products:[];data.stock=allow('shop')?b.stock:[]
 data.feedback=owner?b.feedback:[];data.audit=owner?b.audit.slice(-100):[]
 if(self)data.plans=data.plans.map((p:any)=>({...p,discount:renewalDiscount(b,user.memberId,p,today)}))
 return base
}
