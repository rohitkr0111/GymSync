import {createHash,randomInt} from 'node:crypto'
import bcrypt from 'bcryptjs'
import {z} from 'zod'
import {assert,id,phone,str,roles,access,emptyBranch,local,addDays,active,type Ctx,requireAccess,date} from './core.ts'
import {demo} from './store.ts'
import {activateOrder} from './subscriptions.ts'
export const digest=(s:string)=>createHash('sha256').update(s).digest('hex')
function password(value:any){
 assert(typeof value==='string'&&value.length>=15&&Buffer.byteLength(value)<=72,'Use at least 15 characters and at most 72 bytes.')
 return bcrypt.hashSync(value,12)
}
export function findQR(db:any,token:string){
 if(!token)return
 for(const b of db.branches){
  const key=Object.keys(b.qr).find(k=>b.qr[k]===token)
  if(key)return {b,key}
  const m=b.members.find((m:any)=>m.card===token)
  if(m)return {b,key:'card',m}
 }
}
export function branchesFor(db:any,u:any){return db.branches.filter((b:any)=>b.org===u.org&&b.staff.some((s:any)=>s.id===u.id&&s.active))}
export function identify(db:any,sid:string,branchId?:string,token?:string):Ctx{
 const session=db.sessions.find((s:any)=>s.hash===digest(sid||'')&&s.expires>Date.now())
 const target=findQR(db,token||'')
 const account=session&&db.users.find((u:any)=>u.id===session.uid)
 const branches=account?branchesFor(db,account):[]
 let b:any,user:any={id:'',role:'public',name:'Visitor',permissions:[]}
 if(token)assert(target,'This code has been replaced. Ask the front desk for the current QR.',410)
 if(session?.memberId){
  const branch=db.branches.find((x:any)=>x.id===session.branchId)
  const m=branch?.members.find((x:any)=>x.id===session.memberId&&x.version===session.version)
  if(m&&(!target||branch===target.b)&&(!target?.m||m===target.m)){
   b=branch;user={id:m.id,memberId:m.id,name:m.name,role:'member',permissions:[]}
  }
 }else if(account&&session.version===account.version){
  b=target?branches.find((x:any)=>x.id===target.b.id):branches.find((x:any)=>x.id===(branchId||session.branchId))
  if(!target&&branchId&&!b)assert(false,'Branch access denied.',403)
  if(!target&&!b)b=branches[0]
  if(b||!target&&['owner','operator'].includes(account.role)){
   const grant=b?.staff.find((x:any)=>x.id===account.id)
   user={id:account.id,name:account.name,email:account.email,role:grant?.role||account.role,permissions:grant?.permissions||roles[account.role],temporary:!!account.temporary}
   // Existing non-helper presets previously bundled salary with attendance.
   if(grant&&!grant.custom&&user.role!=='helper'&&user.permissions.includes('own')&&!user.permissions.includes('ownSalary'))user.permissions=[...user.permissions,'ownSalary']
  }
 }
 if(target&&!b)b=target.b
 if(branchId&&b?.id!==branchId)assert(false,'Branch access denied.',403)
 return {b,user,branches:user.role==='owner'?branches:b?[b]:[],qr:target?.key||'',cardId:target?.m?.id,...local(b||{}),account,session}
}
function begin(db:any,params:any,b?:any){
 const sid=id()+id()
 db.sessions=db.sessions.filter((s:any)=>s.expires>Date.now())
 db.sessions.push({...params,hash:digest(sid),branchId:b?.id,expires:Date.now()+8*3600000})
 return {sid,branchId:b?.id}
}
function challenge(db:any,email:string,data:any){
 assert(
  demo || (
    process.env.BREVO_API_KEY &&
    process.env.SMTP_FROM
  ),
  'Email delivery is not configured.',
  503
)
 const code=String(randomInt(100000,1000000)),key=id(),now=Date.now()
 assert(!db.codes.some((x:any)=>x.email===email&&x.issued>now-30000&&x.data.kind===data.kind),'Wait 30 seconds before asking for another code.',429)
 db.codes=db.codes.filter((x:any)=>x.expires>now&&(x.email!==email||x.data.kind!==data.kind))
 db.codes.push({key,email,data,issued:now,expires:now+600000,attempts:0,hash:digest(key+code)})
 if(!demo)db.outbox.push({id:key,to:email,code,expires:now+600000,attempts:0,next:now})
 return {challenge:key,demoCode:demo?code:undefined}
}
export function auth(db:any,a:string,p:any,c:Ctx,sid:string){
 const email=String(p.email||'').trim().toLowerCase()
 const u=db.users.find((x:any)=>x.email===email)
 if(a==='logout'){db.sessions=db.sessions.filter((x:any)=>x.hash!==digest(sid||''));return {logout:true}}
 if(a==='demo'){assert(demo&&u?.demo,'Demo unavailable.',403);return begin(db,{uid:u.id,version:u.version},branchesFor(db,u)[0])}
 if(a==='signup'){
  assert(z.email().safeParse(email).success&&!u,'Enter an unused email address.')
  assert(p.accept===true,'Accept the terms and privacy notice.')
  const trial=db.policy.codes.find((x:any)=>x.code===p.trial)
  assert(!p.trial||trial,'Invalid trial code.')
  return challenge(db,email,{kind:a,details:{id:id(),name:str(p.name,100,true),email,org:id(),phone:phone(p.phone),dial:str(p.dial,6)||'+91',trial:trial?.days,hash:password(p.password),terms:{version:'2026-12',time:c.now},role:'owner',version:0}})
 }
 if(a==='login'){
  assert(u&&bcrypt.compareSync(String(p.password||''),u.hash)&&(!u.temporary||u.temporary>Date.now()),'Incorrect or expired credentials.',401)
  assert(['operator','owner'].includes(u.role)||branchesFor(db,u).length,'No active branch assignment.',403)
  if(['owner','manager','operator'].includes(u.role)||u.temporary)return {...challenge(db,email,{kind:a,uid:u.id,version:u.version}),temporary:!!u.temporary}
  return begin(db,{uid:u.id,version:u.version},branchesFor(db,u)[0])
 }
 if(a==='recovery'){
  assert(u,'Contact the owner if your login is not listed.');return challenge(db,email,{kind:a,uid:u.id,version:u.version})
 }
 if(a==='memberLogin'||a==='memberRecovery'){
  const m=c.b?.members.find((x:any)=>x.mobile===phone(p.mobile)&&(!c.cardId||x.id===c.cardId))
  assert(c.qr&&c.qr!=='staff'&&m,'Ask the front desk to verify your mobile.',401)
  if(a==='memberLogin')assert(/^\d{4}$/.test(p.pin)&&m.pinHash&&bcrypt.compareSync(p.pin,m.pinHash)&&(!m.mustChange||m.pinExpiry>Date.now()),'Incorrect or expired PIN. Ask the desk for help.',401)
  else assert(m.birth&&m.birth.split('-').reverse().join('')===p.birth,'Ask the front desk for help.',401)
  assert(m.email||demo,'No verified email available. Ask the front desk for a reset.',403)
  return {...challenge(db,m.email||m.mobile+'@example.test',{kind:a,memberId:m.id,branchId:c.b.id,version:m.version}),newPin:!!m.mustChange||a==='memberRecovery'}
 }
 if(a==='verify'){
  const entry=db.codes.find((x:any)=>x.key===p.challenge)
  assert(entry&&entry.expires>Date.now()&&entry.attempts<5,'Code expired. Request a new one.',401)
  if(digest(entry.key+String(p.code))!==entry.hash){entry.attempts++;return {failure:'Incorrect code. Check your inbox.'}}
  const data=entry.data;db.codes=db.codes.filter((x:any)=>x!==entry)
  if(data.memberId){
   const m=c.b?.members.find((x:any)=>x.id===data.memberId&&x.version===data.version)
   assert(m&&data.branchId===c.b.id&&c.qr,'Please sign in again.',403)
   if(m.mustChange||data.kind==='memberRecovery'){
    assert(/^\d{4}$/.test(p.pin)&&(!m.pinHash||!bcrypt.compareSync(p.pin,m.pinHash)),'Choose a different four-digit PIN.')
    m.pinHash=bcrypt.hashSync(p.pin,10);m.mustChange=false;m.version=(m.version||0)+1
   }
   return begin(db,{memberId:m.id,version:m.version},c.b)
  }
  let account=db.users.find((x:any)=>x.email===entry.email)
  if(data.kind==='signup'){assert(!account,'This email is already registered.');account=data.details;db.users.push(account)}
  else assert(account&&account.id===data.uid&&account.version===data.version,'Please sign in again.',401)
  if(account.temporary||data.kind==='recovery'){account.hash=password(p.newPassword);account.version++;delete account.temporary}
  return begin(db,{uid:account.id,version:account.version},branchesFor(db,account)[0])
 }
 assert(false,'Unknown authentication request.',404)
}
export function setup(db:any,c:Ctx,a:string,p:any){
 const {user,b,account}=c
 if(a==='branch.add'){
  assert(user.role==='owner','Owner access only.',403)
  const branch=emptyBranch(str(p.name,100,true)),first=!c.branches.length
  if(demo&&process.env.DEMO_DATE)branch.demoDate=date(process.env.DEMO_DATE)
  Object.assign(branch,{org:account.org,phone:account.phone||'',email:account.email,city:str(p.city),address:str(p.address,350),subscription:{status:first?'trial':'pending',until:first?addDays(local(branch).today,(account.trial||db.policy.days)-1):''}})
  branch.staff.push({id:account.id,name:account.name,email:account.email,role:'owner',active:true,permissions:roles.owner})
  if(p.copy){const source=c.branches.find((x:any)=>x.id===p.copy);assert(source,'Source branch not available.',403);branch.plans=source.plans.map((x:any)=>({...x,id:id()}))}
  db.branches.push(branch);c.session.branchId=branch.id;return {switchTo:branch.id}
 }
 if(a==='branch.switch'){assert(c.branches.some((x:any)=>x.id===p.id)||branchesFor(db,account).some((x:any)=>x.id===p.id),'Branch not available.',403);c.session.branchId=p.id;return {switchTo:p.id}}
 if(a==='branch.save'){
  requireAccess(c,'settings.edit')
  for(const k of ['name','address','email','phone','city','description','gst','review','instagram','facebook','youtube','group','whatsapp','timezone','locale','holidays','dial','provider'])if(k in p){
   const v=str(p[k],700,k==='name');if(v&&['instagram','facebook','youtube','review','group','whatsapp'].includes(k))assert(/^https:\/\//.test(v),'Social links must start with https://')
   if(k==='timezone'){try{new Intl.DateTimeFormat('en',{timeZone:v})}catch{assert(false,'Invalid time zone.')}}
   b[k]=v
  }
  assert(Array.isArray(p.hours)&&p.hours.length===7,'Enter seven opening schedules.');b.hours=p.hours.map((v:any)=>str(v,90))
  assert(Number.isFinite(p.tax)&&p.tax>=0&&p.tax<=100,'Invalid tax rate.');b.tax=p.tax
  assert(!p.logo||/^data:image\/(png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(p.logo)&&p.logo.length<500000,'Invalid logo.');b.logo=p.logo||''
  return {}
 }
 if(a==='upi.save'){
  assert(user.role==='owner'&&bcrypt.compareSync(String(p.password),account.hash),'Owner password required.',403)
  assert(!p.enabled||/^[a-zA-Z0-9._-]{2,}@[a-zA-Z0-9.-]{2,}$/.test(p.handle),'Enter a valid UPI ID.')
  b.upi={enabled:!!p.enabled,handle:str(p.handle,120),name:str(p.name,100,!!p.enabled)};return {}
 }
 if(a==='qr.replace'||a==='qr.print'){
  requireAccess(c,'settings.edit');assert(Object.hasOwn(b.qr,p.key),'Unknown destination.')
  if(a==='qr.replace')b.qr[p.key]=id();else b.printed=true;return {}
 }
 if(a==='staff.save'||a==='staff.reset'||a==='staff.remove'){
  requireAccess(c,'staff.edit')
  const existing=b.staff.find((x:any)=>x.id===p.id)
  assert(user.role==='owner'&&!existing?.role?.includes('owner')&&(!p.id||existing),'An owner must manage access. The owner cannot be removed.',403)
  const email=existing?.email||str(p.email,200,true).toLowerCase()
  assert(z.email().safeParse(email).success,'Enter a valid email.')
  let u=db.users.find((x:any)=>x.email===email)
  assert(!u||u.org===b.org&&u.role!=='owner'&&u.role!=='operator','Email already in use.')
  const credential='Start-'+id().slice(0,18)
  if(!u){u={id:id(),org:b.org,version:0,email};db.users.push(u)}
  if(a==='staff.reset'||!u.hash){u.hash=password(credential);u.temporary=Date.now()+86400000;u.version++;if(a==='staff.reset')return {credential}}
  assert(['manager','reception','trainer','helper'].includes(p.role),'Invalid role.')
  const selected=a==='staff.remove'?[]:p.branches
  assert(Array.isArray(selected)&&(a==='staff.remove'||selected.length)&&selected.every((x:any)=>c.branches.some(k=>k.id===x)),'Select assigned branches.')
  u.name=str(p.name,100,true);u.role=p.role;u.version++
  for(const branch of c.branches){
   const s=branch.staff.find((x:any)=>x.id===u.id)
   if(s&&(!selected.includes(branch.id)||!p.active||p.role!==s.role)){
    assert(!branch.members.some((m:any)=>m.trainerId===u.id&&!m.left)&&!branch.classes.some((x:any)=>x.coachId===u.id&&x.date>=c.today&&!x.cancelled),'Reassign clients and future classes first.')
   }
   if(!selected.includes(branch.id)){if(s){s.active=false;s.removed=a==='staff.remove'}continue}
   const permissions=p.custom?access.flatMap(key=>p.permissions.includes(key)?[key,...(p.permissions.includes(key+'.read')?[key+'.read']:[])]:[]):roles[p.role]
   const row={id:u.id,email,name:u.name,role:p.role,phone:str(p.phone,30),active:!!p.active,custom:!!p.custom,permissions,removed:false,branches:selected}
   if(s)Object.assign(s,row);else branch.staff.push(row)
  }
  return !existing&&u.temporary&&bcrypt.compareSync(credential,u.hash)?{credential}:{}
 }
 if(a==='subscription.order'||a==='subscription.cancel'){
  assert(user.role==='owner','Owner access only.',403)
  if(a==='subscription.cancel'){assert(active(b,c.today),'No active subscription.');b.subscription.status='cancelled';return {}}
  const tier=db.policy.tiers.find((x:any)=>x.name===p.tier);assert(tier,'Select an available tier.')
  const order={id:id(),...tier,status:demo&&p.fail?'failed':'pending',date:c.today};b.orders.push(order);return {orderId:order.id}
 }
 if(a==='operator.policy'){
  assert(user.role==='operator','Operator only.',403)
  for(const k of ['days','grace','warning','monthly','annual'])assert(Number.isSafeInteger(p[k])&&p[k]>=0&&p[k]<=100000000,'Check policy values.')
  assert(p.days>=1&&p.days<=365&&p.monthly&&p.annual,'Invalid trial or price.')
  Object.assign(db.policy,{days:p.days,warning:p.warning,grace:p.grace});db.policy.tiers[0].fee=p.monthly;db.policy.tiers[1].fee=p.annual
  if(p.code)assert(!db.policy.codes.some((x:any)=>x.code===p.code.trim()),'Trial code already exists.',409)
  if(p.code)db.policy.codes.push({code:str(p.code,32),days:p.days});return {}
 }
 if(a==='operator.confirm'||a==='subscription.demo'){
  assert(user.role==='operator'||demo&&user.role==='owner'&&a==='subscription.demo','Operator only.',403)
  const branch=user.role==='operator'?db.branches.find((x:any)=>x.id===p.branch):b
  const order=branch?.orders.find((x:any)=>x.id===p.id);assert(order&&order.status==='pending','Order unavailable.',409)
  activateOrder(db,branch,order,p.reference,user.id,a);return {}
 }
}
