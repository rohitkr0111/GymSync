import {randomUUID} from 'node:crypto'
export type Ctx = {b:any,user:any,today:string,time:string,now:string,qr:string,branches:any[],[k:string]:any}
export const id=()=>randomUUID()
export function assert(value:any,message:string,status=400){if(!value) throw Object.assign(new Error(message),{status})}
export function date(s:string){assert(/^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString().slice(0,10)===s,'Enter a valid date.');return s}
export const addDays=(s:string,n:number)=>new Date(Date.parse(date(s))+n*86400000).toISOString().slice(0,10)
export const diff=(a:string,b:string)=>Math.round((Date.parse(a)-Date.parse(b))/86400000)
export function local(b:any){
 const now=new Date(), parts=Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:b.timezone||'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).formatToParts(now).map(x=>[x.type,x.value]))
 return {today:b.demoDate||[parts.year,parts.month,parts.day].join('-'),time:b.demoDate?'17:40':parts.hour+':'+parts.minute,now:now.toISOString()}
}
export function phone(value:any){let s=String(value??'').replace(/[\s()+-]/g,'').replace(/^(91|0)(?=\d{10}$)/,'');assert(/^[6-9]\d{9}$/.test(s),'Enter a valid 10-digit Indian mobile number.');return s}
export function paise(x:any){assert(/^\d{1,10}(\.\d{1,2})?$/.test(String(x)),'Enter a non-negative amount with up to two decimal places.');return Math.round(Number(x)*100)}
export function amount(x:any){assert(Number.isSafeInteger(x)&&x>=0&&x<=999999999999,'Invalid amount.');return x as number}
export function str(x:any,max=160,required=false){assert(x==null||typeof x==='string','Invalid text.');const s=(x||'').trim();assert(s.length<=max&&(!required||s),'Check required text and length.');return s}
export function current(b:any,memberId:string,today:string,type='Gym'){
 if(b.members.find((m:any)=>m.id===memberId)?.left)return
 return b.terms.find((t:any)=>t.memberId===memberId&&t.type===type&&t.start<=today&&t.end>=today&&(!t.cancelled||t.cancelled>today))
}
export function due(b:any,bill:any){return !bill||bill.void?0:bill.total-b.payments.filter((p:any)=>p.billId===bill.id).reduce((sum:number,p:any)=>sum+p.amount,0)}
export const access=['members','checkin','classes','billing','inquiries','shop','expenses','reports','staff','payroll','imports','settings','clients','charts','own','ownSalary','confirm','reverse','export','plans','reminders']
export const roles:any={
 owner:access,manager:access.filter(x=>!['payroll','confirm','reverse'].includes(x)),reception:['members','checkin','classes','billing','inquiries','shop','own','ownSalary','reminders'],trainer:['clients','charts','own','ownSalary'],helper:['own'],member:[],public:[],operator:[]
}
export function can(u:any,key:string){
 if(!u||(['confirm','settings.upi'].includes(key.split('.')[0])&&!['owner','manager'].includes(u.role)))return false
 const list=u.permissions??roles[u.role]??[]
 return u.role==='owner'||list.includes(key)||key.endsWith('.edit')&&list.includes(key.slice(0,-5))&&!list.includes(key.slice(0,-5)+'.read')
}
export function requireAccess(c:Ctx,key:string){assert(can(c.user,key),'You do not have access to this action.',403)}
export function emptyBranch(name:string):any{
 const lists='staff members plans terms bills payments claims visits classes reservations appointments charts assignments measurements leads requests jobs products stock expenses imports shifts punches attendance payruns feedback audit orders publicCharts notices renewals events'.split(' ')
 return {id:id(),name,city:'',address:'',phone:'',email:'',logo:'',timezone:'Asia/Kolkata',locale:'en-IN',currency:'INR',dial:'+91',hours:Array(7).fill('06:00 – 22:00'),holidays:'',tax:0,upi:{enabled:false,handle:'',name:''},settings:{renewalDays:7,riskDays:7},qr:Object.fromEntries(['counter','gate','join','fitness','staff'].map(k=>[k,id()])),...Object.fromEntries(lists.map(k=>[k,[]])),receiptSeq:0,memberSeq:0}
}
export const starterPlans=[['Monthly',30,1000,500,0,0],['Quarterly',90,2700,500,10,0],['Half-yearly',180,5000,0,20,0],['Yearly',365,9000,0,30,0],['PT Monthly',30,5000,0,0,12]].map(([name,days,fee,joining,freeze,sessions])=>({name,days,fee:Number(fee)*100,joining:Number(joining)*100,freeze,sessions,type:sessions?'PT':'Gym',online:true,renew:true,status:'active'}))
export function record(c:Ctx,memberId:string,title:string,detail=''){c.b.events.push({id:id(),memberId,title,detail,date:c.today,time:c.time,actor:c.user.name})}
export function active(b:any,today:string){return ['trial','active','cancelled'].includes(b.subscription?.status)&&b.subscription.until&&addDays(b.subscription.until,b.subscription.grace||0)>=today}
