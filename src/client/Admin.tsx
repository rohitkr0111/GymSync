import { useEffect, useState, type FormEvent } from 'react'
import { BadgeCheck, Building2, Check, CircleCheck, Clock3, Download, ExternalLink, KeyRound, LockKeyhole, PanelTop, Plus, Printer, QrCode, RefreshCw, Settings2, ShieldCheck, Star, UserRoundPlus, UsersRound } from 'lucide-react'
import QRCode from 'qrcode'
import { useApp, can, fmt, money, rupees, diff, todayPlus, Avatar, Badge, CopyButton, Drawer, Empty, Field, PageTitle, Password, Photo, QR, link, initials } from './ui'
import './admin.css'

function values(e:FormEvent<HTMLFormElement>):any {
  e.preventDefault()
  return Object.fromEntries(new FormData(e.currentTarget))
}
const title = (s:string) => s ? s[0].toUpperCase()+s.slice(1) : ''
const accessLabels:any = {
  clients:'My clients',charts:'Workout & diet',own:'Own attendance',ownSalary:'Own salary statements',members:'All members',checkin:'Check-in desk',
  classes:'Classes',billing:'Billing',inquiries:'Inquiries',shop:'Shop',expenses:'Expenses',reports:'Reports',staff:'Staff',
  payroll:'Payroll',imports:'Imports',settings:'Settings',plans:'Membership plans',reminders:'Reminders',
  confirm:'Confirm UPI & renewals',reverse:'Reverse & refund payments',export:'Export reports'
}
const rolesList = ['manager','reception','trainer','helper']
const weekdays = ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday']
function AccessDenied() {
  return <section className="card"><Empty title="Access restricted" text="Ask the branch owner for the required permissions."/></section>
}
function Credentials({credential,close}:any) {
  return <Drawer title="Temporary sign-in" onClose={close}><div className="stack">
    <KeyRound color="var(--primary)" size={28}/><h3>{credential.email}</h3>
    <p>Share this single-use password privately. It expires after 24 hours and must be changed on first sign-in. It will not be shown again.</p>
    <div className="admin-secret">{credential.value}</div>
    <div className="actions"><CopyButton value={credential.value} label="Copy password"/><button className="btn primary" onClick={close}>Done</button></div>
  </div></Drawer>
}
function StaffEditor({row,close,onCredential}:any) {
  const { b,roles,access,branches,busy,run } = useApp()
  const [role,setRole] = useState(row.role || 'reception')
  const [assigned,setAssigned] = useState<string[]>(row.branches || [b.id])
  const [permissions,setPermissions] = useState<string[]>(row.custom ? row.permissions : roles[role])
  const [custom,setCustom] = useState(!!row.custom)
  function preset(r:string) {setRole(r);setPermissions(roles[r]);setCustom(false)}
  function change(k:string,v:string) {
    const clean = permissions.filter(x=>x!==k && x!==k+'.read')
    if(v!=='none') clean.push(k)
    if(v==='view') clean.push(k+'.read')
    setPermissions(clean);setCustom(true)
  }
  async function save(e:FormEvent<HTMLFormElement>) {
    const fields=values(e)
    const out=await run('staff.save',{...fields,id:row.id,email:row.email || fields.email,active:row.active!==false,role,branches:assigned,permissions,custom},'Staff access saved')
    if(out?.credential)onCredential({email:fields.email,value:out.credential})
    else if(out) close()
  }
  return <Drawer title={row.id?'Edit staff access':'Add staff member'} onClose={close} wide
    footer={<><button className="btn" onClick={close}>Cancel</button><button form="staff-save" type="submit" disabled={busy || !assigned.length} className="btn primary">Save access</button></>}>
    <form id="staff-save" onSubmit={save} className="stack">
      <div className="form-grid">
        <Field label="Full name"><input name="name" required maxLength={100} defaultValue={row.name}/></Field>
        <Field label="Login email"><input type="email" name="email" required maxLength={200} readOnly={!!row.id} defaultValue={row.email}/></Field>
        <Field label="Mobile · optional"><input type="tel" name="phone" maxLength={30} defaultValue={row.phone}/></Field>
        <Field label="Role preset"><select value={role} onChange={e=>preset(e.target.value)}>{rolesList.map(r=><option key={r} value={r}>{title(r)}</option>)}</select></Field>
      </div>
      <div><h3>Assigned branches</h3><small>This access applies to every checked branch.</small></div>
      <div className="admin-checks">{branches.map((x:any)=><label key={x.id} className="admin-check">
        <input type="checkbox" checked={assigned.includes(x.id)} onChange={e=>setAssigned(e.target.checked?[...assigned,x.id]:assigned.filter(id=>id!==x.id))}/>{x.name}
      </label>)}</div>
      {!assigned.length && <div className="alert bad">Select at least one branch.</div>}
      <div className="between"><h3>Effective permissions</h3><button className="link" type="button" onClick={()=>preset(role)}>Reset to default</button></div>
      <small>Changing a role restores its preset. Only the owner can change staff access or edit the UPI payee.</small>
      <div className="admin-grants">{access.map((key:string)=>{
        const atomic = ['confirm','reverse','export','ownSalary'].includes(key)
        const allowed = key!=='confirm' || role==='manager'
        const value = !allowed || !permissions.includes(key)?'none':permissions.includes(key+'.read')?'view':'edit'
        return <label key={key} className="between"><span>{accessLabels[key] || title(key)}</span>
          <select value={value} disabled={!allowed} onChange={e=>change(key,e.target.value)}>
            <option value="none">No access</option>
            {!atomic && <option value="view">View only</option>}
            <option value="edit">{atomic?'Allowed':'View & edit'}</option>
          </select></label>
      })}</div>
      {!row.id && <div className="alert">New logins receive a one-time temporary password after saving.</div>}
    </form>
  </Drawer>
}
function Staff() {
  const { b,user,run,busy,go } = useApp()
  const [row,setRow] = useState<any>()
  const [credential,setCredential] = useState<any>()
  const [search,setSearch] = useState('')
  const owner = user.role==='owner'
  const staff = b.staff.filter((s:any)=>[s.name,s.email,s.role].join(' ').toLowerCase().includes(search.toLowerCase()))
  async function change(s:any,action:string) {
    const label = action==='reset'?'Replace the password and sign out':action==='remove'?'Remove from all branches':s.active?'Suspend access for':'Restore access for'
    if(!window.confirm(label+' '+s.name+'?')) return
    const out=await run('staff.'+action,{id:s.id,role:s.role,name:s.name,phone:s.phone,active:!s.active,branches:s.branches || [b.id],permissions:s.permissions,custom:s.custom},
      action==='reset'?'Password reset':action==='remove'?'Staff access removed':s.active?'Access suspended':'Access restored')
    if(out?.credential)setCredential({email:s.email,value:out.credential})
  }
  return <div className="admin-page">
    <PageTitle title="Staff" subtitle={b.staff.filter((s:any)=>s.active).length+' active logins · '+b.name}>
      {can(user,'settings') && <button className="btn" onClick={()=>go('qr','staff')}><QrCode/>Staff QR</button>}
      {owner && <button className="btn primary" onClick={()=>setRow({})}><UserRoundPlus/>Add staff</button>}
    </PageTitle>
    <section className="card">
      <div className="pad between"><h2>Branch team</h2><input className="admin-search" type="search" aria-label="Search staff" placeholder="Search name, role or email" value={search} onChange={e=>setSearch(e.target.value)}/></div>
      {!staff.length && <Empty title="No matching staff" text="Try a different name, role or email."/>}
      {staff.map((s:any)=><div className="admin-staff" key={s.id}>
        <div className="admin-identity"><Avatar name={s.name} size={40}/><div><strong>{s.name}{s.id===user.id?' · You':''}</strong><small>{s.email}</small>{s.phone && <small>{s.phone}</small>}</div></div>
        <div>{title(s.role)}<small>{s.custom?'Custom access':'Role preset'} · {s.branches?.length || 1} branch{(s.branches?.length || 1)>1?'es':''}</small></div>
        <span><Badge tone={s.active?'good':'neutral'}>{s.active?'Active':'Suspended'}</Badge></span>
        {owner && s.role!=='owner' ? <div className="actions">
          <button className="btn small" onClick={()=>setRow(s)}>Edit access</button>
          <details className="admin-more"><summary>More</summary><div className="card stack">
            <button disabled={busy} onClick={()=>change(s,'reset')}>Reset password</button>
            <button disabled={busy} onClick={()=>change(s,'save')}>{s.active?'Suspend':'Restore'}</button>
            <button className="negative" disabled={busy} onClick={()=>change(s,'remove')}>Remove</button>
          </div></details>
        </div> : <span className="muted"><LockKeyhole size={15}/> Owner managed</span>}
      </div>)}
    </section>
    {row && <StaffEditor row={row} close={()=>setRow(null)} onCredential={(v:any)=>{setRow(null);setCredential(v)}}/>}
    {credential && <Credentials credential={credential} close={()=>setCredential(null)}/>}
  </div>
}

function Branches() {
  const { b,branches,user,busy,run,go,today } = useApp()
  const [add,setAdd] = useState(false)
  return <div className="admin-page">
    <PageTitle title="Branches" subtitle="Each location has its own members, payments and subscription.">
      {user.role==='owner' && <button className="btn primary" onClick={()=>setAdd(true)}><Plus/>Add branch</button>}
    </PageTitle>
    <section className="card">
      {branches.map((x:any)=><div className="admin-branch" key={x.id}>
        <div className="admin-identity"><span className="admin-symbol"><Building2 size={21}/></span><div><h3>{x.name}</h3><small>{[x.address,x.city].filter(Boolean).join(', ') || 'Address not added'}</small><small>{x.phone}</small></div></div>
        <div><SubscriptionBadge branch={x} today={today}/><small>{x.subscription.until ? 'Through '+fmt(x.subscription.until) : 'Activation required'}</small></div>
        {x.id===b.id ? <div className="actions"><Badge tone="info">Current</Badge>{can(user,'settings.edit') && <button className="btn small" onClick={()=>go('settings')}>Edit branch</button>}</div>
         : <button className="btn" disabled={busy} onClick={()=>run('branch.switch',{id:x.id},'Switched to '+x.name)}>Switch branch</button>}
      </div>)}
    </section>
    {add && <Drawer title="Add a branch" onClose={()=>setAdd(false)}>
      <form className="stack" onSubmit={async e=>{const v=values(e);if(await run('branch.add',v,'Branch created · activation required'))setAdd(false)}}>
        <Field label="Gym name"><input name="name" required maxLength={100}/></Field>
        <Field label="City"><input name="city" maxLength={160}/></Field>
        <Field label="Address"><textarea name="address" maxLength={350}/></Field>
        <Field label="Copy plans & prices"><select name="copy"><option value="">Start with no plans</option>{branches.map((x:any)=><option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
        <div className="alert">Copied prices can be edited independently. No member data, staff grants, receipts, UPI details or QR codes are copied.</div>
        <p className="muted">The new branch requires its own software subscription before use. Creating it does not charge you.</p>
        <button className="btn primary" disabled={busy}>Create branch</button>
      </form>
    </Drawer>}
  </div>
}
function Upi() {
  const { b,user,run,busy } = useApp()
  const [enabled,setEnabled] = useState(!!b.upi.enabled)
  return <section className="card pad stack">
    <div className="between"><h2>Direct UPI payments</h2><Badge tone={b.upi.enabled?'good':'neutral'}>{b.upi.enabled?'Enabled':'Off'}</Badge></div>
    <p>Members pay this branch directly. Returning from a payment app never settles a bill. Check your bank before confirming any claim.</p>
    {user.role==='owner' ? <form className="stack" onSubmit={async e=>{
      const form=e.currentTarget,v=values(e)
      if(await run('upi.save',{...v,enabled},'UPI details saved')) (form.elements.namedItem('password') as HTMLInputElement).value=''
    }}>
      <label className="admin-check"><input type="checkbox" checked={enabled} onChange={e=>setEnabled(e.target.checked)}/>Accept UPI in the member portal and join page</label>
      <div className="form-grid">
        <Field label="Payee UPI ID"><input name="handle" maxLength={120} required={enabled} defaultValue={b.upi.handle} placeholder="gym@bank"/></Field>
        <Field label="Display name"><input name="name" maxLength={100} required={enabled} defaultValue={b.upi.name || b.name}/></Field>
      </div>
      <Field label="Owner password" hint="Confirm your login password, never a banking PIN."><Password name="password" autoComplete="current-password" required/></Field>
      <div><button className="btn primary" disabled={busy}>Save UPI details</button></div>
    </form> : <p className="muted">{b.upi.name} {b.upi.handle} · Only the owner can change these details.</p>}
  </section>
}
function Feedback() {
  const { b } = useApp()
  return <section className="card"><div className="between pad"><h2>Private member feedback</h2><Badge>{b.feedback.length} responses</Badge></div>
    {!b.feedback.length && <Empty title="No feedback yet" text="Private ratings and comments from the member portal will appear here."/>}
    {b.feedback.slice().reverse().map((x:any)=><div className="admin-line" key={x.id}><div className="between"><strong>{b.members.find((m:any)=>m.id===x.memberId)?.name || 'Member'}</strong><span className="row"><Star size={16}/>{x.rating}/5 · {fmt(x.date)}</span></div><p>{x.note}</p></div>)}
  </section>
}
function Audit() {
  const { b }=useApp()
  return <section className="card"><div className="pad"><h2>Recent activity</h2><small>Last 100 recorded branch actions</small></div>
    {!b.audit.length && <Empty title="No actions recorded yet"/>}
    {b.audit.slice().reverse().map((x:any)=><div className="admin-line between" key={x.id}><div><strong>{x.action}</strong><small>{b.staff.find((s:any)=>s.id===x.actor)?.name || 'Member, visitor or system'}</small></div><span>{new Date(x.now).toLocaleString('en-IN',{timeZone:b.timezone})}</span></div>)}
  </section>
}
function useSupportWindow() {
  const {support}=useApp()
  const [now,tick]=useState(support?.now || Date.now())
  useEffect(()=>{
    const offset=(support?.now || Date.now())-Date.now()
    const update=()=>tick(Date.now()+offset)
    update()
    const timer=window.setInterval(update,1000)
    window.addEventListener('focus',update)
    return ()=>{window.clearInterval(timer);window.removeEventListener('focus',update)}
  },[support?.now])
  return (support?.grants || []).filter((g:any)=>!g.revokedAt && g.expires>now)
}
const supportTime=(n:number)=>new Date(n).toLocaleString('en-IN',{dateStyle:'medium',timeStyle:'medium'})
function OwnerSupport() {
  const {support,run,busy,b}=useApp()
  const [grant]=useSupportWindow()
  const operators=support?.operators || []
  const person=(id:string)=>operators.find((o:any)=>o.id===id)?.name || 'Former operator'
  return <div className="stack">
    <section className="card pad stack">
      <div className="between"><h2>Diagnostic access</h2><Badge tone={grant?'good':'neutral'}>{grant?'Active':'Off'}</Badge></div>
      <p>Allow one platform operator to inspect {b.name}’s plan, class and reminder counts and configuration checks. No profiles, private records, payment details or changes are allowed. Each inspection is logged.</p>
      {grant?<div className="between admin-access">
        <div><strong>{person(grant.operatorId)} · {grant.topic}</strong><small>Ends {supportTime(grant.expires)} · {grant.reads} inspections</small></div>
        <button className="btn danger" disabled={busy} onClick={()=>run('support.revoke',{id:grant.id},'Support access revoked')}>Revoke access</button>
      </div>:!operators.length?<Empty title="No support operator available" text="Access remains disabled."/>:
      <form className="stack" onSubmit={async e=>{
        const v=values(e)
        await run('support.grant',{...v,minutes:Number(v.minutes),approved:!!v.approved},'Read-only support access approved')
      }}>
        <Field label="Platform operator"><select required name="operatorId">{operators.map((o:any)=><option key={o.id} value={o.id}>{o.name} · {o.id.slice(0,8)}</option>)}</select></Field>
        <div className="form-grid">
          <Field label="Topic"><select name="topic">{['Setup','Access','Scheduling','Reminders'].map(k=><option key={k}>{k}</option>)}</select></Field>
          <Field label="Access duration"><select name="minutes">{[15,30,60].map(n=><option key={n} value={n}>{n} minutes</option>)}</select></Field>
        </div>
        <label className="admin-check"><input type="checkbox" name="approved" required/>I approve temporary read-only diagnostics for this branch.</label>
        <div><button className="btn primary" disabled={busy}><ShieldCheck/>Approve support access</button></div>
      </form>}
    </section>
    {!!support?.grants?.length && <section className="card"><h2 className="pad">Session history</h2>
      {support.grants.map((g:any)=><div className="admin-line between" key={g.id}>
        <div><strong>{person(g.operatorId)} · {g.topic}</strong><small>Approved {supportTime(g.created)} · {g.reads} inspections</small>
          {g.lastRead && <small>Last inspected {supportTime(g.lastRead)}</small>}</div>
        <Badge tone={g.id===grant?.id?'good':'neutral'}>{g.revokedAt?'Revoked':g.id===grant?.id?'Active':'Expired'}</Badge>
      </div>)}
    </section>}
  </div>
}
function OperatorSupport(){
  const {branches,run,busy}=useApp()
  const grants=useSupportWindow()
  const [result,setResult]=useState<any>()
  const current=grants.find((g:any)=>g.id===result?.id)
  useEffect(()=>{
    if(result && !current)setResult(null)
    if(!result)return
    const timer=window.setTimeout(()=>setResult(null),Math.max(0,result.expires-result.now))
    return ()=>window.clearTimeout(timer)
  },[result,!!current])
  const labels:any={activePlans:'Active plans',scheduledClasses:'Class records',pendingReminders:'Pending reminders',hoursConfigured:'Hours configured',checkInEnabled:'Member self check-in',qrConfigured:'QR codes configured'}
  const branch=(g:any)=>branches.find((b:any)=>b.id===g.branch)?.name
  return <div className="stack">
    <section className="card">
      <div className="pad"><h2>Owner-approved diagnostics</h2><small>Read only. Every inspection is logged in the branch’s access log.</small></div>
      {!grants.length && <Empty title="No active approvals" text="The owner can approve a temporary session under Gym settings → Support."/>}
      {grants.map((g:any)=><div className="admin-line between" key={g.id}>
        <div><strong>{branch(g)} · {g.topic}</strong><small>Expires {supportTime(g.expires)}</small></div>
        <button className="btn" disabled={busy} onClick={async()=>{
          setResult(null)
          const out=await run('support.inspect',{branch:g.branch,id:g.id})
          if(out?.diagnostics)setResult(out)
        }}>Inspect</button>
      </div>)}
    </section>
    {current && result && <section className="card pad stack">
      <div className="between"><h2>{branch(current)}</h2><button className="btn small" onClick={()=>setResult(null)}>Close diagnostics</button></div>
      <small>Snapshot · {supportTime(result.now)}</small>
      <dl className="admin-diagnostics">{Object.entries(labels).map(([k,label]:any)=>{
        const v=result.diagnostics[k]
        return <div className="between" key={k}><dt>{label}</dt><dd>{typeof v==='boolean'?(v?'Yes':'No'):v}</dd></div>
      })}</dl>
    </section>}
  </div>
}
function Retention(){
 const {b,run,busy}=useApp()
 const [days,set]=useState(String(b.settings.retentionDays||0))
 return <form className="card pad stack" onSubmit={async e=>{
  e.preventDefault()
  const confirmed=!Number(days)||confirm('Remove the listed private details automatically when the retention period ends? This cannot be undone.')
  if(confirmed)await run('retention.save',{days:Number(days),confirmed},'Retention policy saved')
 }}>
  <h2>Private data retention</h2>
  <p>Choose when the worker removes photos, birth dates, addresses, emergency contacts, goals and health notes from departed profiles and resolved join requests. It also revokes departed members' PINs. Names, contact numbers, financial records and other history remain.</p>
  <Field label="Days after departure or resolved application submission" hint="0 = manual review only. Automatic removal: 30 to 3,650 days.">
    <input type="number" min="0" max="3650" required value={days} onChange={e=>set(e.target.value)}/>
  </Field>
  <small>Runs once per active branch day. Restoring a backup can reintroduce data; apply the policy again before reopening.</small>
  <div><button className="btn primary" disabled={busy}>Save retention policy</button></div>
 </form>
}
function Settings({id}:any) {
  const { b,busy,run,user,go }=useApp()
  const owner = user.role==='owner', editable=can(user,'settings.edit')
  const tabs:any={details:'Gym details',hours:'Opening hours',links:'Social links',upi:'UPI',...(owner?{feedback:'Feedback',retention:'Retention',support:'Support',audit:'Access log'}:{})}
  const [tab,setTab]=useState(tabs[id]?id:'details')
  const [logo,setLogo]=useState(b.logo)
  const [dirty,setDirty]=useState(false)
  useEffect(()=>{
    if(!dirty)return
    const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue=''}
    window.addEventListener('beforeunload',warn)
    return ()=>window.removeEventListener('beforeunload',warn)
  },[dirty])
  async function save(e:FormEvent<HTMLFormElement>) {
    const v=values(e)
    const hours=weekdays.map((_,i)=>v['day'+i] || b.hours[i])
    if(await run('branch.save',{...v,hours,logo,tax:Number(v.tax ?? b.tax)},'Branch settings saved'))setDirty(false)
  }
  function choose(k:string){
    if(k===tab || dirty && !window.confirm('Discard unsaved changes?'))return
    setDirty(false);setLogo(b.logo);setTab(k)
  }
  return <div className="admin-page">
    <PageTitle title="Branch settings" subtitle={b.name}>{can(user,'settings') && <button className="btn" onClick={()=>go('qr')}><QrCode/>QR centre</button>}</PageTitle>
    <div className="tabs admin-tabs">{Object.entries(tabs).map(([k,v]:any)=><button key={k} className={tab===k?'active':''} onClick={()=>choose(k)}>{v}</button>)}</div>
    {tab==='upi'?<Upi/>:tab==='feedback'?<Feedback/>:tab==='audit'?<Audit/>:tab==='support'?<OwnerSupport/>:tab==='retention'?<Retention/>:
    <form key={tab} className="card pad stack" onChange={()=>setDirty(true)} onSubmit={save}>
      <div className="between"><h2>{tabs[tab]}</h2>{dirty && <Badge tone="warn">Unsaved changes</Badge>}</div>
      <fieldset className="admin-form stack" disabled={!editable}>
        {tab==='details' && <>
          <div className="row">{!logo && <Avatar name={b.name} size={60}/>}<Photo label="Square logo · centre crop" value={logo} onChange={(v:string)=>{setLogo(v);setDirty(true)}}/></div>
          <div className="form-grid">{[['name','Gym name'],['email','Business email','email'],['dial','Country code'],['phone','Branch phone','tel'],['city','City'],['gst','GST number · optional'],['address','Address'],['description','Description']].map(([name,label,type])=><Field label={label} key={name}><input required={name==='name'} type={type || 'text'} name={name} maxLength={name==='name'?100:350} defaultValue={b[name]}/></Field>)}</div>
          <hr className="divider"/><h3>Regional & billing preferences</h3>
          <div className="form-grid">
            <Field label="Locale"><select name="locale" defaultValue={b.locale}><option value="en-IN">English · India</option><option value="hi-IN">हिन्दी · भारत</option></select></Field>
            <Field label="Time zone"><input name="timezone" required defaultValue={b.timezone} list="admin-zones"/><datalist id="admin-zones">{Intl.supportedValuesOf('timeZone').map(z=><option key={z} value={z}/>)}</datalist></Field>
            <Field label="Tax on membership fees · %"><input name="tax" type="number" required min={0} max={100} step=".01" defaultValue={b.tax}/></Field>
            <Field label="Messaging provider"><select name="provider" defaultValue={b.provider || 'manual'}><option value="manual">WhatsApp · staff device</option><option disabled>Automatic delivery · not connected</option></select></Field>
          </div>
        </>}
        {tab==='hours' && <>
          <p className="muted">Enter opening and closing times, split shifts or “Closed”.</p>
          <div className="form-grid">{weekdays.map((day,i)=><Field key={day} label={day}><input name={'day'+i} defaultValue={b.hours[i]} required maxLength={90}/></Field>)}</div>
          <Field label="Holiday overrides" hint="Include a date with each exception."><textarea name="holidays" rows={4} maxLength={700} defaultValue={b.holidays} placeholder="26 Jan 2027 · 08:00 – 12:00"/></Field>
        </>}
        {tab==='links' && <>
          <p className="muted">Use secure https:// links. Members see the same Google review link at every rating.</p>
          <div className="form-grid">{[['instagram','Instagram'],['facebook','Facebook'],['youtube','YouTube'],['group','WhatsApp group or channel'],['whatsapp','Gym WhatsApp'],['review','Google review']].map(([k,l])=><Field key={k} label={l}><input type="url" name={k} defaultValue={b[k]} maxLength={700} placeholder="https://"/></Field>)}</div>
        </>}
      </fieldset>
      {editable && <div className="actions"><button className="btn primary" disabled={busy}>{busy?'Saving…':'Save changes'}</button></div>}
    </form>}
  </div>
}

const destinations:any = {
  counter:['Counter','Open your gym portal','View your plan, check in or join the gym.',PanelTop],
  gate:['Gate','Check in here','Scan and sign in to record your visit.',BadgeCheck],
  join:['Online join','Join our gym','Explore memberships or book a free trial.',UserRoundPlus],
  fitness:['Fitness Corner','Fitness Corner','Browse free workouts, meal ideas and health tips.',Star],
  staff:['Staff','Staff attendance','Sign in with your staff account to clock in or out.',Clock3]
}
function Identity({b}:any) {
  return <div className="admin-poster-logo">{b.logo?<img src={b.logo} alt=""/>:<span>{initials(b.name)}</span>}<strong>{b.name}</strong></div>
}
async function downloadPoster(b:any,key:string,url:string) {
  const [,heading,instruction]=destinations[key]
  const canvas=document.createElement('canvas')
  canvas.width=1400;canvas.height=1800
  const pen=canvas.getContext('2d')!
  pen.fillStyle='#fff';pen.fillRect(0,0,1400,1800)
  pen.textAlign='center';pen.fillStyle='#102134'
  if(b.logo){
    const img=new Image();img.src=b.logo;await img.decode()
    pen.drawImage(img,620,60,160,160)
  }else {
    pen.fillStyle='#006e60';pen.fillRect(625,70,150,150)
    pen.fillStyle='#fff';pen.font='bold 72px Arial';pen.fillText(initials(b.name),700,170,135)
  }
  pen.fillStyle='#102134';pen.font='bold 62px Arial';pen.fillText(b.name,700,305,1210)
  pen.font='bold 91px Arial';pen.fillText(heading,700,460,1230)
  pen.font='42px Arial';pen.fillText(instruction,700,555,1250)
  const code=document.createElement('canvas')
  await QRCode.toCanvas(code,url,{width:940,margin:4,errorCorrectionLevel:'M'})
  pen.drawImage(code,230,595,940,940)
  pen.font='31px monospace';pen.fillText(url,700,1580,1240)
  pen.fillStyle='#006e60';pen.font='bold 34px Arial';pen.fillText('Access only · Not a payment QR',700,1700)
  const a=document.createElement('a')
  a.download=key+'-poster.png';a.href=canvas.toDataURL('image/png');a.click()
}
function QRCentre({id}:any) {
  const { b,user,run,busy,notify,go }=useApp()
  const [key,setKey]=useState(Object.hasOwn(destinations,id)?id:'counter')
  const [print,setPrint]=useState(false)
  const [label,heading,instruction]=destinations[key]
  const editable=can(user,'settings.edit')
  const url=link(b.qr[key])
  const poster=<div className="admin-poster">
    <Identity b={b}/><h2>{heading}</h2><p>{instruction}</p>
    <div className="admin-code"><QR key={url} value={url} size={240}/></div>
    <small>{url}</small><strong>Access only · Not a payment QR</strong>
  </div>
  async function printPoster() {
    if(editable && !await run('qr.print',{key}))return
    window.print()
  }
  return <div className="admin-page">
    <PageTitle title="QR centre" subtitle="Share a destination or prepare a poster for this branch.">
      {can(user,'members') && <button className="btn" onClick={()=>go('members')}><UsersRound/>Member cards</button>}
    </PageTitle>
    <div className="admin-qr-grid">
      <div className="stack">
        <section className="card admin-choices">{Object.entries(destinations).map(([k,[name,,text,Icon]]:any)=><button key={k} className={k===key?'chosen':''} aria-pressed={k===key} onClick={()=>setKey(k)}>
          <span className="admin-symbol"><Icon/></span><span><strong>{name}</strong><small>{text}</small></span>{k===key && <CircleCheck size={20}/>}
        </button>)}</section>
        {key==='staff' && <div className="alert">A static poster can be photographed. Use a rotating code in staff attendance when you need additional presence checks.</div>}
        {key==='gate' && b.settings?.selfCheckin===false && <div className="alert bad">Self check-in is disabled in the check-in desk rules.</div>}
        <section className="card pad stack">
          <div className="between"><h3>{label} link</h3><a className="link" target="_blank" rel="noreferrer" href={url}>Open <ExternalLink/></a></div>
          <div className="admin-url">{url}</div>
          <div className="actions"><CopyButton value={url}/>
            {editable && <button className="btn" disabled={busy} onClick={async()=>{
              if(window.confirm('Replace this '+label+' code? Its current link and every printed copy will stop working.')) await run('qr.replace',{key},'Previous QR revoked')
            }}><RefreshCw/>Replace code</button>}
          </div>
        </section>
      </div>
      <section className="card pad stack">{poster}
        <div className="admin-center actions">
          <button className="btn" onClick={()=>downloadPoster(b,key,url).catch(()=>notify('The poster could not be downloaded. Try printing instead.',true))}><Download/>Download PNG</button>
          <button className="btn primary" onClick={()=>setPrint(true)}><Printer/>Print poster</button>
        </div>
      </section>
    </div>
    {print && <Drawer title="Print preview" onClose={()=>setPrint(false)} footer={<button className="btn primary" disabled={busy} onClick={printPoster}><Printer/>Print or save PDF</button>}>{poster}</Drawer>}
  </div>
}
function SubscriptionBadge({branch,today}:any) {
  const s=branch.subscription
  const actual=s.until && s.until<today?(todayPlus(s.until,s.grace||0)>=today?'grace':'expired'):s.status
  return <Badge tone={actual==='active'?'good':actual==='trial'?'info':actual==='expired'?'bad':'warn'}>{title(actual)}</Badge>
}
function Invoice({branch,order,close}:any) {
  return <Drawer title="Subscription invoice" onClose={close} footer={<button className="btn primary" onClick={()=>window.print()}><Printer/>Print or save PDF</button>}>
    <div className="stack">
      <h2 className="row"><img src="/mark.svg" width="32" height="32" alt=""/>GymSync · Software subscription</h2><Badge tone="good">Paid</Badge>
      <div><small>Bill to</small><h3>{branch.name}</h3><div>{branch.city}</div></div>
      <div><small>Order number</small>{order.id}</div>
      <div className="between"><span>Payment date</span><strong>{fmt(order.date)}</strong></div>
      <div className="between"><span>Reference</span><strong>{order.reference}</strong></div>
      <hr className="divider"/><div className="between"><strong>{order.name} · {order.days} days</strong><strong>{money(order.fee)}</strong></div>
      <small>Software access for one branch. This is not a gym membership receipt.</small>
    </div>
  </Drawer>
}
function Orders({branch,operator=false}:any) {
  const {demo,run,busy}=useApp()
  const [invoice,setInvoice]=useState<any>()
  const [verify,setVerify]=useState<any>()
  const orders=branch.orders || []
  return <section className="card">
    <div className="pad between"><h2>{operator?branch.name:'Orders & invoices'}</h2><small>{orders.length} orders</small></div>
    {!orders.length && <Empty title="No orders yet" text="Paid orders will include a printable invoice."/>}
    {orders.slice().reverse().map((x:any)=><div className="admin-line between" key={x.id}>
      <div><strong>{x.name} · {money(x.fee)}</strong><small>{fmt(x.date)} · {x.id.slice(0,8)}</small></div>
      <div className="actions"><Badge tone={x.status==='paid'?'good':x.status==='failed'?'bad':'warn'}>{title(x.status)}</Badge>
        {x.status==='paid' && <button className="btn small" onClick={()=>setInvoice(x)}>Invoice</button>}
        {x.status==='pending' && (operator || demo) && <button className="btn small" onClick={()=>setVerify(x)}>{operator?'Verify payment':'Demo: confirm'}</button>}
        {x.status==='failed' && !operator && <button className="btn small" disabled={busy} onClick={()=>run('subscription.order',{tier:x.name},'New order awaiting verification')}>Retry</button>}
      </div>
    </div>)}
    {invoice && <Invoice order={invoice} branch={branch} close={()=>setInvoice(null)}/>}
    {verify && <Drawer title={operator?'Verify subscription payment':'Simulate successful payment'} onClose={()=>setVerify(null)}>
      <form className="stack" onSubmit={async e=>{
        const v=values(e)
        if(await run(operator?'operator.confirm':'subscription.demo',{...v,id:verify.id,branch:branch.id},'Subscription activated'))setVerify(null)
      }}>
        <h3>{branch.name}</h3><p>{verify.name} · {verify.days} days · {money(verify.fee)}</p>
        <div className="admin-url">{verify.id}</div>
        <Field label={operator?'Verified payment reference':'Demo reference'}><input name="reference" required maxLength={120} defaultValue={operator?'':'DEMO-'+verify.id.slice(0,8)}/></Field>
        {operator && <label className="admin-check"><input type="checkbox" required/>I verified the payment amount, branch and order against the provider statement.</label>}
        {!operator && <div className="alert">Test adapter only. No bank transaction will occur.</div>}
        <button className="btn primary" disabled={busy}>Confirm and activate</button>
      </form>
    </Drawer>}
  </section>
}
function Subscription() {
  const { b,today,active,demo,policy,busy,run,go }=useApp()
  const [tier,setTier]=useState<any>()
  const [failed,setFailed]=useState(false)
  const sub=b.subscription, days=diff(sub.until,today)
  const pending=b.orders.some((x:any)=>x.status==='pending')
  return <div className="admin-page">
    <PageTitle title="Subscription" subtitle={'GymSync software · '+b.name}>
      <button className="btn" onClick={()=>go('branches')}><Building2/>Branches</button>
    </PageTitle>
    <div className="stack">
      <section className="card pad stack">
        <div className="between"><div className="admin-identity"><span className="admin-symbol"><ShieldCheck/></span><div><h2>{b.name}</h2><small>{b.city}</small></div></div><SubscriptionBadge branch={b} today={today}/></div>
        <div className="between">
          <div>{active?<><strong>{sub.status==='trial'?'Trial ends':'Access through'} {fmt(sub.until)}</strong><small>{sub.status==='cancelled'?'Cancelled · access continues until this date.':'Renew by '+fmt(sub.until)+' for uninterrupted access.'}</small></>:<strong>Activate this branch to resume daily work.</strong>}</div>
          {active && sub.status!=='cancelled' && <button className="btn danger small" disabled={busy} onClick={()=>{if(window.confirm('Cancel renewal for this branch? Your current access remains until '+fmt(sub.until)+'.'))run('subscription.cancel',{},'Renewal cancelled')}}>Cancel renewal</button>}
        </div>
        {active && days<=policy.warning && <div className="alert">{days<0?'Grace period through '+fmt(todayPlus(sub.until,sub.grace||0)):days===0?'Last day of paid access':days+' days left'}. Renew below to keep this branch running.</div>}
        {!active && <div className="alert">Records are preserved. Subscription, branch switching and authorized exports remain available.</div>}
        {pending && <div className="alert">An order is awaiting verification. {demo?'Use Demo: confirm in Orders & invoices to simulate settlement.':'Contact the operator with your order number for manual confirmation.'}</div>}
      </section>
      <div><h2>Choose a plan</h2><small>Software fees are separate from member collections. Each plan covers this branch only.</small></div>
      <div className="grid2">{policy.tiers.map((t:any)=><section className="card pad stack" key={t.name}>
        <h3>{t.name}</h3><div><strong className="admin-price">{money(t.fee)}</strong><span className="muted"> / {t.days} days</span></div>
        <small>All gym tools for one location. Manual renewal, no automatic charge.</small>
        <button className="btn primary" disabled={busy || pending} onClick={()=>{setTier(t);setFailed(false)}}>{active && sub.status!=='trial'?'Renew':'Buy plan'}</button>
      </section>)}</div>
      <Orders branch={b}/>
    </div>
    {tier && <Drawer title="Review order" onClose={()=>setTier(null)}>
      <div className="stack"><h3>{b.name}</h3><div className="between"><span>{tier.name} · {tier.days} days</span><strong>{money(tier.fee)}</strong></div>
        <p>After payment verification, access will run through {fmt(todayPlus(active?sub.until:today,active?tier.days:tier.days-1))}. Your branch data and membership prices will not change.</p>
        {demo?<><div className="alert">Demo checkout. No money will be charged.</div><label className="admin-check"><input type="checkbox" checked={failed} onChange={e=>setFailed(e.target.checked)}/>Simulate a failed checkout</label></>:<div className="alert">Online payment is not connected. This creates a pending order for manual operator verification.</div>}
        <button className="btn primary" disabled={busy} onClick={async()=>{if(await run('subscription.order',{tier:tier.name,fail:failed},failed?'Demo checkout failed · branch status unchanged':'Order awaiting verification'))setTier(null)}}>Create order · {money(tier.fee)}</button>
      </div>
    </Drawer>}
  </div>
}
function Operator() {
  const { branches,policy,busy,run,today }=useApp()
  const [tab,setTab]=useState('Accounts')
  const [query,setQuery]=useState('')
  const filtered=branches.filter((b:any)=>(b.name+' '+b.city).toLowerCase().includes(query.toLowerCase()))
  return <div className="admin-page admin-operator">
    <PageTitle title="Platform administration" subtitle="Software accounts and billing only. Gym records are private."/>
    <div className="tabs admin-tabs">{['Accounts','Orders','Pricing & trials','Support'].map(x=><button className={tab===x?'active':''} key={x} onClick={()=>setTab(x)}>{x}</button>)}</div>
    {['Accounts','Orders'].includes(tab) && <div className="stack">
      <input className="admin-search" type="search" placeholder="Search gym or city" aria-label="Search gyms" value={query} onChange={e=>setQuery(e.target.value)}/>
      {!filtered.length && <Empty title="No matching branches"/>}
      {tab==='Accounts'?<section className="card">{filtered.map((x:any)=><div key={x.id} className="admin-branch">
        <div><h3>{x.name}</h3><small>{x.city} · {x.id.slice(0,8)}</small></div>
        <div><SubscriptionBadge branch={x} today={today}/><small>{x.subscription.until && 'Until '+fmt(x.subscription.until)}</small></div>
        <button className="btn" onClick={()=>{setQuery(x.name);setTab('Orders')}}>{x.orders.filter((r:any)=>r.status==='pending').length} pending · View orders</button>
      </div>)}</section>:filtered.map((x:any)=><Orders key={x.id} branch={x} operator/>)}
    </div>}
    {tab==='Pricing & trials' && <form className="card pad stack" onSubmit={async e=>{
      const form=e.currentTarget,v=values(e)
      if(await run('operator.policy',{days:+v.days,warning:+v.warning,grace:+v.grace,monthly:rupees(v.monthly),annual:rupees(v.annual),code:v.code},'Subscription policy saved'))(form.elements.namedItem('code') as HTMLInputElement).value=''
    }}>
      <h2>Software subscription policy</h2>
      <div className="form-grid">
        <Field label="30 days · ₹"><input name="monthly" type="number" min=".01" step=".01" max={1000000} required defaultValue={policy.tiers[0].fee/100}/></Field>
        <Field label="365 days · ₹"><input name="annual" type="number" min=".01" step=".01" max={1000000} required defaultValue={policy.tiers[1].fee/100}/></Field>
        <Field label="Trial days"><input name="days" type="number" min={1} max={365} required defaultValue={policy.days}/></Field>
        <Field label="New trial code · optional"><input name="code" maxLength={32}/></Field>
        <Field label="Expiry warning · days"><input name="warning" type="number" min={0} max={365} required defaultValue={policy.warning}/></Field>
        <Field label="Grace period · days"><input name="grace" type="number" min={0} max={365} required defaultValue={policy.grace}/></Field>
      </div>
      {!!policy.codes.length && <div className="row">Active codes: {policy.codes.map((c:any,i:number)=><Badge key={i}>{c.code} · {c.days} days</Badge>)}</div>}
      <div><button className="btn primary" disabled={busy}>Save policy</button></div>
    </form>}
    {tab==='Support' && <OperatorSupport/>}
  </div>
}
export function Admin({page,id}:{page:string,id?:string}) {
  const {user}=useApp()
  if(page==='operator')return user.role==='operator'?<Operator/>:<AccessDenied/>
  if(page==='staff' && can(user,'staff'))return <Staff/>
  if(page==='branches' && user.role==='owner')return <Branches/>
  if(page==='settings' && can(user,'settings'))return <Settings id={id}/>
  if(page==='qr' && can(user,'settings'))return <QRCentre id={id}/>
  if(page==='subscription' && user.role==='owner')return <Subscription/>
  return <AccessDenied/>
}
