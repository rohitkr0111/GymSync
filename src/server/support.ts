import { active, assert, id, type Ctx } from './core.ts'

// Support has its own read-only projection. It never creates a staff grant or a gym session.
type Grant = {
  id:string, ownerId:string, operatorId:string, topic:string, created:number,
  expires:number, revokedAt?:number, reads:number, lastRead?:number
}
const topics = ['Access','Scheduling','Reminders','Setup']
const grants = (b:any):Grant[] => b.supportGrants || []
const live = (g:Grant,now:number) => !g.revokedAt && g.created <= now && now < g.expires

function owner(c:Ctx) {
  return c.user.role==='owner' && c.b && c.account?.id===c.user.id && c.b.org===c.account.org &&
    c.b.staff.some((s:any)=>s.id===c.user.id && s.role==='owner' && s.active)
}
function operator(c:Ctx) {
  return c.user.role==='operator' && c.account?.role==='operator' && c.account.id===c.user.id
}
function audit(b:any,c:Ctx,g:Grant,action:string,now:number) {
  b.audit.push({id:id(),actor:c.user.id,action,now:new Date(now).toISOString(),target:g.id,reason:g.topic})
}

export function supportView(db:any,c:Ctx) {
  const now=Date.now()
  if(owner(c)) return {
    operators:db.users.filter((u:any)=>u.role==='operator').map((u:any)=>({id:u.id,name:u.name})),
    grants:grants(c.b).slice(-30).reverse().map(({ownerId,...g})=>g),now
  }
  if(operator(c)) return {
    now,grants:db.branches.flatMap((b:any)=>grants(b)
      .filter(g=>g.operatorId===c.user.id && live(g,now))
      .map(({id,expires,topic})=>({id,expires,topic,branch:b.id})))
  }
  return undefined
}

export function supportAction(db:any,c:Ctx,action:string,p:any) {
  const now=Date.now()
  if(action==='support.inspect'){
    assert(operator(c),'Platform support sign-in required.',403)
    const b=db.branches.find((x:any)=>x.id===p.branch)
    const g=b && grants(b).find(x=>x.id===p.id && x.operatorId===c.user.id)
    assert(g && live(g,now),'Support access is unavailable, expired or revoked.',403)
    g.reads++; g.lastRead=now
    audit(b,c,g,action,now)
    // Explicit allowlist: no names, monetary values, identifiers, URLs, tokens or free-form text.
    return {id:g.id,now,expires:g.expires,diagnostics:{
      activePlans:b.plans.filter((x:any)=>x.status==='active').length,
      scheduledClasses:b.classes.filter((x:any)=>!x.cancelled).length,
      pendingReminders:b.jobs.filter((x:any)=>x.kind==='outreach' && x.status==='pending').length,
      hoursConfigured:b.hours.length===7 && b.hours.every((h:any)=>!!h),
      checkInEnabled:b.settings.selfCheckin!==false,
      qrConfigured:['gate','staff','counter','fitness','join'].every(key=>!!b.qr[key])
    }}
  }
  assert(owner(c) && (!p.branch || p.branch===c.b.id),'Only this branch’s owner can manage support.',403)
  const {b}=c
  if(action==='support.grant'){
    assert(active(b,c.today),'Activate this branch first.',403)
    assert(p.approved===true && topics.includes(p.topic) && [15,30,60].includes(p.minutes),
      'Approve a topic and a duration of 15, 30 or 60 minutes.')
    assert(db.users.some((u:any)=>u.role==='operator' && u.id===p.operatorId),'Select a platform support account.')
    assert(!grants(b).some(g=>live(g,now)),'Revoke the existing session before approving another.',409)
    const g:Grant={id:id(),ownerId:c.user.id,operatorId:p.operatorId,topic:p.topic,created:now,expires:now+p.minutes*60000,reads:0}
    ;(b.supportGrants ||= []).push(g)
    audit(b,c,g,action,now)
    return {id:g.id,expires:g.expires}
  }
  assert(action==='support.revoke','Unknown support action.',404)
  const g=grants(b).find(x=>x.id===p.id)
  assert(g && live(g,now),'No active session to revoke.',409)
  g!.revokedAt=now
  audit(b,c,g!,action,now)
  return {revoked:true}
}
