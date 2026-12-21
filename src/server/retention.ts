import {assert,addDays,id,type Ctx} from './core.ts'
export function setRetention(c:Ctx,p:any){
 assert(c.user.role==='owner','Only owners manage retention.',403)
 const days=Number(p.days)
 assert(Number.isInteger(days)&&(days===0||days>=30&&days<=3650),'Choose manual review or 30–3650 days.')
 assert(!days||p.confirmed===true,'Confirm removal of old contact and health details.')
 c.b.settings.retentionDays=days
 c.b.settings.retentionUpdated=c.now
 return {days}
}
// Only discard the explicitly selected contact/health fields, not transaction history or active members.
export function retain(b:any,today:string,now:string){
 const days=b.settings.retentionDays
 if(!days||b.settings.lastRetention===today)return 0
 const threshold=addDays(today,-days)
 let count=0
 for(const m of b.members){
  if(!m.left||m.left>threshold||m.privateDetailsRemoved)continue
  for(const key of ['medical','goal','photo','address','emergency','birth','pinHash','pinExpiry'])delete m[key]
  m.card=id();m.version=(m.version||0)+1;m.privateDetailsRemoved=today
  count++
 }
 for(const r of b.requests){
  if(!['rejected','accepted'].includes(r.status)||r.date>threshold||r.privateDetailsRemoved)continue
  for(const key of ['medical','goal','photo','address','emergency','birth'])delete r[key]
  r.privateDetailsRemoved=today;count++
 }
 if(count)b.audit.push({id:id(),action:'retention.minimize',actor:'worker',now,reason:String(count)+' profiles and applications'})
 b.settings.lastRetention=today
 return count
}
