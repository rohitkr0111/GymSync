import { useState, type FormEvent } from 'react'
import { BadgeCheck, CalendarClock, Check, CircleCheck, Copy, MessageCircle, Phone, Plus, Search, Send, Settings2, UsersRound } from 'lucide-react'
import { useApp, money, fmt, todayPlus, diff, Drawer, Field, Empty, Badge, Avatar, PageTitle, QR, copy, can } from './ui'
import './growth.css'

function values(e: FormEvent<HTMLFormElement>): any {
  e.preventDefault()
  return Object.fromEntries(new FormData(e.currentTarget))
}
const inPaise = (v: any) => Math.round((Number(v) || 0) * 100)
const pretty = (v: string) => v ? fmt(v.slice(0,10)) + (v.length > 10 ? ' · ' + v.slice(11,16) : '') : 'Not scheduled'
const chat = (mobile: string, message: string) => 'https://wa.me/91' + mobile + '?text=' + encodeURIComponent(message)
const beforeText = 'Hi {name}, your {plan} at {gym} {when} ({date}). Renew at {link}.'
const afterText = 'Hi {name}, your {plan} at {gym} {when} ({date}). We’d love to see you again! Renew at {link}.'
function activeOffer(b: any,today: string) {
  const o = b.settings?.offer
  return o?.active && (!o.from || o.from <= today) && (!o.until || o.until >= today) ? o : null
}
function promoTotal(plan: any, rate: number, discount = 0) {
  if (!plan) return 0
  const base = plan.fee + plan.joining - Math.round(plan.fee * discount / 100)
  return base + Math.round(base * (rate || 0) / 100)
}
function Contacts({person}:any) {
  const { b } = useApp()
  return <div className="row">
    <a className="btn small" href={'tel:+91' + person.mobile}><Phone size={15}/>Call</a>
    {person.whatsapp && <a className="btn small" href={chat(person.mobile,'Hi ' + person.name + ', this is ' + b.name + ' following up on your inquiry.')} target="_blank" rel="noreferrer"><MessageCircle size={15}/>WhatsApp</a>}
  </div>
}
function Summary({items}:any) {
  return <div className="card growth-stats">{items.map(([label,value]:any) => <div key={label}><span className="muted">{label}</span><strong>{value}</strong></div>)}</div>
}
function Personal({row = {}}:any) {
  return <><Field label="Full name"><input name="name" autoComplete="name" required minLength={2} maxLength={90} defaultValue={row.name}/></Field>
    <Field label="Mobile · +91"><input name="mobile" type="tel" autoComplete="tel" required placeholder="10-digit number" defaultValue={row.mobile}/></Field></>
}
function OptIn({checked = false}:any) {
  return <label className="growth-check"><input type="checkbox" name="whatsapp" defaultChecked={checked}/>Allow WhatsApp updates from this gym</label>
}
async function photoData(file?: File) {
  if (!file) return ''
  if (!['image/png','image/jpeg','image/webp'].includes(file.type) || file.size > 5000000) throw new Error('Use a JPEG, WebP or PNG under 5 MB.')
  const img = await createImageBitmap(file)
  const canvas = document.createElement('canvas')
  const scale = Math.min(1,360 / Math.max(img.width,img.height))
  canvas.width = Math.round(img.width * scale)
  canvas.height = Math.round(img.height * scale)
  canvas.getContext('2d')!.drawImage(img,0,0,canvas.width,canvas.height)
  img.close()
  return canvas.toDataURL('image/jpeg',0.8)
}
function PublicJoin({trial}:any) {
  const { b,today,run,busy,notify,qr } = useApp()
  const plans = b.plans.filter((p:any) => p.status === 'active' && p.online)
  const [mode,setMode] = useState(trial ? 'trial' : 'join')
  const [planId,setPlanId] = useState(plans[0]?.id)
  const [method,setMethod] = useState('desk')
  const [photo,setPhoto] = useState(''), [uploading,setUploading] = useState(false)
  const [code,setCode] = useState('')
  const plan = plans.find((p:any) => p.id === planId)
  const offer = activeOffer(b,today)
  const total = promoTotal(plan,b.tax,offer?.joinDiscount)
  const upi = method === 'upi' && !!total && !!b.upi?.enabled && !!b.upi.handle
  const url = 'upi://pay?' + new URLSearchParams({pa:b.upi?.handle || '',pn:b.upi?.name || b.name,am:(total/100).toFixed(2),cu:'INR'})
  const isTrial = mode === 'trial'
  async function submit(e:FormEvent<HTMLFormElement>) {
    const v = values(e)
    const source = new URLSearchParams(location.search).get('source') || (qr === 'counter' ? 'Counter' : 'Online')
    const res = await run(isTrial ? 'growth.trial' : 'growth.apply',{ ...v, source, whatsapp:!!v.whatsapp,consent:!!v.consent,
      ...(!isTrial ? {photo,total,planId,upi,handle:upi ? b.upi.handle : undefined} : {}) })
    if (res) setCode(res.code)
  }
  if (code) return <section className="card pad stack growth-public" role="status">
    <CircleCheck size={36} color="var(--primary)"/><h2>{isTrial ? 'Trial requested' : 'Application received'}</h2>
    <div>Reference <strong>{code}</strong></div>
    <p>{isTrial ? 'The desk will contact you to confirm your preferred slot. No membership has been created.' :
      (upi ? 'Your payment is awaiting bank verification. ' : '') + 'Your membership starts only after the desk approves your request.'}</p>
    {b.phone && <a className="btn" href={'tel:' + b.phone}><Phone size={16}/>Call {b.name}</a>}
  </section>
  return <div className="stack growth-public">
    <div className="tabs"><button className={!isTrial?'active':''} onClick={() => setMode('join')}>Become a member</button><button className={isTrial?'active':''} onClick={() => setMode('trial')}>Book a free trial</button></div>
    <form className="card pad stack" onSubmit={submit}>
      <h2>{isTrial ? 'Try a session' : 'Join ' + b.name}</h2>
      <div className="form-grid"><Personal/></div>
      {isTrial ? <>
        <Field label="Activity"><input name="interest" required maxLength={100} placeholder="Yoga, weights, group class…"/></Field>
        <Field label="Preferred date & time"><input name="next" type="datetime-local" required min={today+'T00:00'}/></Field>
        <div className="muted">Free trial only. The gym will confirm the time before your visit.</div>
      </> : <>
        <div className="form-grid">
          <Field label="Gender"><select name="gender"><option value="">Prefer not to say</option><option>Female</option><option>Male</option><option>Non-binary</option><option>Other</option></select></Field>
          <Field label="Date of birth"><input type="date" max={today} name="birth"/></Field>
          <Field label="Area or address"><input name="address" maxLength={300} autoComplete="street-address"/></Field>
          <Field label="Emergency contact"><input type="tel" name="emergency"/></Field>
          <Field label="Email"><input type="email" name="email" autoComplete="email"/></Field>
          <Field label="Fitness goal"><input name="goal" maxLength={250}/></Field>
          <Field label="Referrer number or mobile"><input name="referrer" maxLength={30}/></Field>
          <Field label="Photo · optional"><input type="file" accept="image/png,image/jpeg,image/webp" onChange={async e => {
            const file = e.target.files?.[0]
            setUploading(true); setPhoto('')
            try {setPhoto(await photoData(file))} catch (err:any) {notify(err.message,true)} finally {setUploading(false)}
          }}/></Field>
        </div>
        {photo && <Avatar name="Applicant" photo={photo}/>}
        <details><summary>Optional health or injury note</summary><div className="stack growth-details">
          <Field label="Private note"><textarea name="medical" maxLength={600}/></Field>
          <label className="growth-check"><input type="checkbox" name="consent"/>I consent to the gym storing this note for my training and safety.</label>
        </div></details>
        <h3>Choose a package</h3>
        {offer && <div className="growth-tint">{offer.text}</div>}
        {!plans.length && <Empty title="No packages available online" text="Call the desk or choose a free trial."/>}
        <div className="growth-plans">{plans.map((p:any) => <label className={'growth-plan ' + (p.id === planId ? 'selected' : '')} key={p.id}>
          <input type="radio" name="package" value={p.id} checked={p.id === planId} onChange={() => {setPlanId(p.id);setMethod('desk')}}/>
          <span><strong>{p.name}</strong><small>{p.days} days{p.sessions ? ' · ' + p.sessions + ' PT sessions' : ''}</small>
          <small>{money(p.fee)} fee + {money(p.joining)} joining{offer?.joinDiscount ? ' · ' + offer.joinDiscount + '% off fee' : ''}</small></span>
          <strong>{money(promoTotal(p,b.tax,offer?.joinDiscount))}</strong>
        </label>)}</div>
        {plan && <><div className="row between"><strong>Total{b.tax ? ' incl. ' + b.tax + '% tax' : ''}</strong><strong>{money(total)}</strong></div>
          <Field label="How would you like to pay?"><select value={method} onChange={e => setMethod(e.target.value)}>
            <option value="desk">Pay at the desk</option>
            <option value="upi" disabled={!b.upi?.enabled || !b.upi?.handle || !total}>UPI now{!b.upi?.enabled ? ' · unavailable' : ''}</option>
          </select></Field>
          {upi && <div className="growth-tint stack"><strong>Pay {money(total)} to {b.upi.name}</strong><span>{b.upi.handle}</span>
            <a className="btn primary" href={url}>Open UPI app</a>
            <details><summary>Show payment QR for another device</summary><QR value={url} size={170}/></details>
            <Field label="UPI reference · optional"><input name="reference" maxLength={80}/></Field>
            <div>Payment is subject to bank verification. Never share your UPI PIN.</div>
            <label className="growth-check"><input type="checkbox" required/>I have paid {money(total)}</label>
          </div>}
        </>}
      </>}
      <OptIn/>
      <button className="btn primary" disabled={busy || uploading || (!isTrial && !plan)}>{isTrial ? 'Request free trial' : 'Submit application'}</button>
    </form>
  </div>
}

function EditLead({row,close}:any) {
  const { b,busy,run } = useApp()
  async function save(e:FormEvent<HTMLFormElement>) {
    const v = values(e)
    if (await run('growth.lead',{...v,id:row.id,budget:inPaise(v.budget),whatsapp:!!v.whatsapp},'Inquiry saved')) close()
  }
  return <Drawer title={row.id ? 'Edit inquiry' : 'New inquiry'} onClose={close}>
    <form className="stack" onSubmit={save}><div className="form-grid">
      <Personal row={row}/>
      <Field label="Source"><select name="source" defaultValue={row.source}>{['Walk-in','WhatsApp','Instagram','Referral','Online','Counter'].map(v => <option key={v}>{v}</option>)}</select></Field>
      <Field label="Interest level"><select name="heat" defaultValue={row.heat || 'Warm'}>{['Cold','Warm','Hot'].map(v => <option key={v}>{v}</option>)}</select></Field>
      <Field label="Interested in"><input name="interest" maxLength={100} defaultValue={row.interest}/></Field>
      <Field label="Budget · ₹"><input name="budget" type="number" min={0} step=".01" defaultValue={row.budget ? row.budget/100 : ''}/></Field>
      <Field label="Assigned to"><select name="assignee" defaultValue={row.assignee}><option value="">Unassigned</option>{b.staff.filter((s:any) => s.active).map((s:any) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
      {row.status !== 'closed' && <Field label="Next follow-up"><input type="datetime-local" name="next" defaultValue={row.next}/></Field>}
    </div>
    <Field label="Notes"><textarea name="notes" defaultValue={row.notes} maxLength={900}/></Field>
    <OptIn checked={row.whatsapp}/>
    <button className="btn primary" disabled={busy}>Save inquiry</button></form>
  </Drawer>
}
function Follow({row,close,join,edit}:any) {
  const { b,user,run,busy } = useApp()
  const [closed,setClosed] = useState(row.status === 'closed')
  const [trial,setTrial] = useState(row.trial)
  return <Drawer title={row.name} onClose={close}><div className="stack">
    <div className="row between"><span>+91 {row.mobile}</span><Contacts person={row}/></div>
    <div className="growth-tint stack"><span>{row.source} · {row.interest || 'General inquiry'}{row.budget ? ' · ' + money(row.budget) : ''}</span>
      <div>Assigned to {b.staff.find((s:any) => s.id === row.assignee)?.name || 'no one'}</div>
      {row.notes && <div>{row.notes}</div>}
      {row.trial && <strong>Trial · {row.trial} · {pretty(row.preferred)}</strong>}
    </div>
    {can(user,'inquiries.edit') && <>
    <div className="row"><button className="btn" onClick={edit}>Edit inquiry</button>{can(user,'members.edit') && <button className="btn primary" onClick={join}><UsersRound size={16}/>Join</button>}</div>
    <form className="stack" onSubmit={async e => {
      const v = values(e)
      if (await run('growth.follow',{...v,id:row.id,status:closed?'closed':'open'},'Follow-up saved')) close()
    }}>
      <h3>Log a follow-up</h3>
      {row.trial && <><Field label="Trial status"><select name="trial" value={trial} onChange={e=>setTrial(e.target.value)}>
        {['Requested','Confirmed','Rescheduled','Attended','No-show'].map(t=><option key={t}>{t}</option>)}
      </select></Field>
      {['Confirmed','Rescheduled'].includes(trial) && <Field label="Trial slot"><input type="datetime-local" required name="preferred" defaultValue={row.preferred}/></Field>}</>}
      <Field label="Outcome or note"><textarea required maxLength={500} name="outcome" placeholder="What did you agree on?"/></Field>
      <Field label="Status"><select value={closed?'closed':'open'} onChange={e => setClosed(e.target.value === 'closed')}><option value="open">Open</option><option value="closed">Closed · stop follow-ups</option></select></Field>
      {!closed && <Field label="Next follow-up"><input type="datetime-local" name="next" defaultValue={row.next}/></Field>}
      <button className="btn primary" disabled={busy}>Save follow-up</button>
    </form></>}
    {!!row.events?.length && <h3>Activity</h3>}
    {row.events?.slice().reverse().map((x:any,i:number) => <div key={i}><small className="muted">{fmt(x.date)} · {x.time} · {x.actor}</small><div>{x.text}</div></div>)}
  </div></Drawer>
}
function Admission({row,application,close}:any) {
  const { b,user,run,busy,today,openMember,openReceipt } = useApp()
  const [planId,setPlanId] = useState(row.planId || '')
  const [start,setStart] = useState(today)
  const [amount,setAmount] = useState('')
  const [result,setResult] = useState<any>()
  const plan = application ? row.quote : b.plans.find((p:any) => p.id === planId)
  const total = application ? row.total : promoTotal(plan,b.tax)
  const paid = row.claim?.status === 'confirmed'
  async function save(e:FormEvent<HTMLFormElement>) {
    const v = values(e)
    const res = await run(application ? 'growth.accept' : 'growth.convert',{ ...v,id:row.id,planId,start,amount:paid ? total : inPaise(amount) },'Member admitted')
    if (res) setResult(res)
  }
  return <Drawer title={result ? 'Admission complete' : 'Admit ' + row.name} onClose={close}>
    {result ? <div className="stack"><BadgeCheck size={32} color="var(--primary)"/><h3>{row.name}</h3>
      {result.pin && <div className="growth-tint">Single-use setup PIN: <strong>{result.pin}</strong>. Share privately. Valid for 30 minutes.</div>}
      <button className="btn primary" onClick={() => {close();openMember(result.memberId)}}>Open profile</button>
      {result.paymentId && <button className="btn" onClick={() => {close();openReceipt(result.paymentId)}}>Print receipt</button>}
    </div> : <form className="stack" onSubmit={save}>
      <div><strong>{row.name}</strong><div className="muted">+91 {row.mobile} · {row.source}</div></div>
      {!application && <><Field label="Membership"><select value={planId} onChange={e => {setPlanId(e.target.value);setAmount('')}}>
        <option value="">Register without a plan</option>
        {can(user,'billing.edit') && b.plans.filter((p:any) => p.status === 'active').map((p:any) => <option key={p.id} value={p.id}>{p.name} · {money(promoTotal(p,b.tax))}</option>)}
      </select></Field>
      <Field label="Referrer number or mobile"><input name="referrer" maxLength={30}/></Field></>}
      {plan && <>
        <Field label="Start date"><input type="date" required value={start} onChange={e=>setStart(e.target.value)}/></Field>
        <div className="growth-tint stack"><strong>{plan.name} · {plan.days} days</strong>
          {start && <span>{fmt(start)} – {fmt(todayPlus(start,plan.days-1))}</span>}
          <div className="row between"><span>Fee + joining</span><span>{money(plan.fee)} + {money(plan.joining)}</span></div>
          {!!row.discount && <div className="row between"><span>Offer</span><span>−{money(row.discount)}</span></div>}
          <div className="row between"><strong>Total incl. tax</strong><strong>{money(total)}</strong></div>
        </div>
        {plan.type === 'PT' && <Field label="Trainer"><select name="trainerId" required><option value="">Choose a trainer</option>{b.staff.filter((s:any)=>s.role === 'trainer' && s.active).map((s:any)=><option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>}
        {paid ? <Badge tone="good">UPI verified · {money(total)} · {row.claim.reference}</Badge> : <>
          <div className="row"><button type="button" className="btn small" onClick={()=>setAmount(String(total/100))}>Full</button><button type="button" className="btn small" onClick={()=>setAmount('0')}>Not received yet</button></div>
          <div className="form-grid">
            <Field label="Received · ₹"><input type="number" min="0" max={total/100} step=".01" value={amount} onChange={e=>setAmount(e.target.value)} placeholder="0.00"/></Field>
            <Field label="Method"><select name="method">{['Cash','UPI','Bank','Card'].map(m=><option key={m}>{m}</option>)}</select></Field>
          </div>
          {inPaise(amount)>0 && <Field label="Reference"><input name="reference" maxLength={80}/></Field>}
          <div className="row between"><strong>Balance due</strong><strong>{money(total-inPaise(amount))}</strong></div>
        </>}
      </>}
      <button className="btn primary" disabled={busy}>{application ? 'Accept and admit' : 'Create member'}</button>
    </form>}
  </Drawer>
}

function Inquiries({id}:any) {
  const { b,user,today,go,openMember,time } = useApp()
  const [from,setFrom] = useState(''), [to,setTo] = useState(today), [query,setQuery] = useState('')
  const [status,setStatus] = useState(id === 'due' ? 'Due' : 'Open')
  const [mode,setMode] = useState(''), [key,setKey] = useState(id || '')
  const selected = b.leads.find((l:any)=>l.id === key)
  const open = (row:any,m:string) => {setKey(row?.id);setMode(m)}
  const close = () => setMode('')
  const cohort = b.leads.filter((l:any)=>(!from || l.date >= from) && (!to || l.date <= to))
  const active = cohort.filter((l:any)=>l.status === 'open')
  const joined = cohort.filter((l:any)=>l.status === 'joined')
  const due = active.filter((l:any)=>l.next && l.next <= today+'T'+(time || '23:59'))
  const groups:any = {'Open':active,'Due':due,'Trials':cohort.filter((l:any)=>l.trial),'Joined':joined,'Closed':cohort.filter((l:any)=>l.status === 'closed'),'All':cohort}
  const rows = groups[status].filter((l:any)=>(l.name+' '+l.mobile+' '+l.interest).toLowerCase().includes(query.toLowerCase()))
    .sort((a:any,c:any)=>(a.next || 'z').localeCompare(c.next || 'z'))
  return <div className="stack">
    <PageTitle title="Inquiries" subtitle="Walk-ins, free trials and follow-ups">
      <button className="btn" onClick={()=>go('requests')}>Join requests · {b.requests.filter((r:any)=>r.status === 'pending').length}</button>
      {can(user,'inquiries.edit') && <button className="btn primary" onClick={()=>open(null,'edit')}><Plus size={17}/>New inquiry</button>}
    </PageTitle>
    <div className="row between">
      <div className="row"><Field label="Created from"><input type="date" value={from} max={to || today} onChange={e=>setFrom(e.target.value)}/></Field>
        <Field label="To"><input type="date" value={to} min={from} max={today} onChange={e=>setTo(e.target.value)}/></Field></div>
      <small className="muted">Conversion = joined ÷ all {cohort.length} inquiries in this period</small>
    </div>
    {from && to && from > to && <div className="alert">The end date must be on or after the start date.</div>}
    <Summary items={[['Follow-ups due',due.length],['Open leads',active.length],['Joined',joined.length],['Conversion',cohort.length ? Math.round(joined.length/cohort.length*100)+'%' : '—']]}/>
    <section className="card">
      <div className="pad row between"><div className="tabs">{Object.keys(groups).map(k=><button key={k} className={status===k?'active':''} onClick={()=>setStatus(k)}>{k} {groups[k].length}</button>)}</div>
      <label className="growth-search"><Search size={16}/><input type="search" value={query} onChange={e=>setQuery(e.target.value)} aria-label="Search inquiries" placeholder="Name, phone or interest"/></label></div>
      {!rows.length ? <Empty title="No matching inquiries" text="Try another date range or filter."/> :
      <div className="growth-list">{rows.map((l:any)=><div className="growth-row" key={l.id}>
        <div className="growth-person"><Avatar name={l.name}/><div><button className="link" onClick={()=>l.status==='joined'?openMember(l.memberId):open(l,'follow')}>{l.name}</button><small>{l.mobile} · {l.source}</small></div></div>
        <div><strong>{l.interest || 'General inquiry'}</strong><small>{l.trial ? 'Trial · '+l.trial : l.heat+' lead'}</small></div>
        <div>{l.status === 'open' ? <><small>Next follow-up</small><span className={due.includes(l)?'growth-due':''}>{pretty(l.next)}</span></> : <Badge tone={l.status === 'joined'?'good':'neutral'}>{l.status}</Badge>}</div>
        <div className="row">{l.status === 'open' && <a href={'tel:+91'+l.mobile} className="icon-btn" aria-label={'Call '+l.name}><Phone size={17}/></a>}
          <button className="btn small" onClick={()=>l.status === 'joined' ? openMember(l.memberId) : open(l,'follow')}>{l.status === 'joined'?'Open profile':l.status==='closed'?'Review':'Follow up'}</button></div>
      </div>)}</div>}
    </section>
    {mode==='edit' && <EditLead row={selected || {}} close={close}/>}
    {mode==='follow' && selected && <Follow row={selected} close={close} join={()=>setMode('join')} edit={()=>setMode('edit')}/>}
    {mode==='join' && selected && <Admission row={selected} close={close}/>}
  </div>
}

function Review({row,close,accept}:any) {
  const { b,user,run,busy } = useApp()
  const [reject,setReject] = useState(false)
  const [missing,setMissing] = useState(false)
  const pending = row.claim?.status === 'pending'
  const duplicate = b.members.some((m:any)=>m.mobile===row.mobile)
  const editable = can(user,'inquiries.edit')
  return <Drawer title={'Application · '+row.code} onClose={close}><div className="stack">
    <div className="growth-person"><Avatar name={row.name} photo={row.photo}/><div><h3>{row.name}</h3><small>{row.mobile} · {row.source} · {fmt(row.date)} {row.time}</small></div></div>
    <Contacts person={row}/>
    <div className="growth-tint stack"><div className="row between"><strong>{row.quote.name} · {row.quote.days} days</strong><strong>{money(row.total)}</strong></div>
      <div>{row.claim ? 'UPI · '+row.claim.status:'Pay at the desk'}</div>{row.claim?.reason && <span>{row.claim.reason}</span>}
    </div>
    <dl className="growth-info">{Object.entries({Goal:row.goal,Email:row.email,Gender:row.gender,'Birth date':row.birth && fmt(row.birth),Address:row.address,Emergency:row.emergency,Referrer:row.referrer,'Private health note':row.medical,'Reason':row.reason}).filter(([,v])=>v).map(([k,v]:any)=><div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    {duplicate && <div className="alert">An existing member uses this mobile. Resolve the duplicate before admitting.</div>}
    {pending && <div className="card pad stack">
      <h3>Check the bank first</h3>
      <div>{money(row.claim.amount)} · {row.claim.payee}<br/>{row.claim.reference || 'No reference provided'} · {fmt(row.date)} {row.time}</div>
      {editable && can(user,'confirm') ? <form className="stack" onSubmit={async e=>{
        const v=values(e)
        if (await run('growth.verify',{id:row.id,...v,received:!missing},missing?'Marked not received':'Verified · accept to issue a receipt')) setMissing(false)
      }}>
        {missing ? <Field label="Reason"><input name="reason" required maxLength={250}/></Field> : <>
          <Field label="Bank reference"><input name="reference" required maxLength={80} defaultValue={row.claim.reference}/></Field>
          <label className="growth-check"><input type="checkbox" required/>I matched the amount, time and payee in the bank account.</label>
        </>}
        <div className="row"><button type="button" className="btn" onClick={()=>setMissing(!missing)}>{missing?'Cancel':'Not received'}</button><button className={'btn '+(missing?'danger':'primary')} disabled={busy}>{missing?'Save reason':'Confirm received'}</button></div>
      </form> : <small>Awaiting verification by an authorized manager.</small>}
    </div>}
    {!pending && editable && row.status === 'pending' && (reject ? <form className="stack" onSubmit={async e=>{
      const v=values(e)
      if (window.confirm('Reject this application?') && await run('growth.reject',{...v,id:row.id},row.claim?.status==='confirmed'?'Sent for refund review':'Application rejected')) close()
    }}>
      {row.claim?.status==='confirmed' && <div className="alert">Bank funds were received. This will require refund review; no money is returned automatically.</div>}
      <Field label="Reason for rejection"><textarea name="reason" required maxLength={250}/></Field>
      <div className="row"><button className="btn" type="button" onClick={()=>setReject(false)}>Cancel</button><button className="btn danger" disabled={busy}>Reject application</button></div>
    </form> : <div className="row">
      <button className="btn" onClick={()=>setReject(true)}>Reject</button>
      {can(user,'members.edit') && can(user,'billing.edit') && <button className="btn primary" disabled={duplicate} onClick={accept}>Review admission</button>}
    </div>)}
    {row.status==='refund review' && <div className="alert">Refund review required · {row.claim.reference}. Reconcile this payment with the bank before taking further action.</div>}
  </div></Drawer>
}

function Requests({id}:any) {
  const { b,go,openMember,link,notify } = useApp()
  const [key,setKey] = useState(id || '')
  const [accept,setAccept] = useState(false)
  const [status,setStatus] = useState('pending')
  const row = b.requests.find((r:any)=>r.id===key)
  const rows = b.requests.filter((r:any)=>r.status===status).reverse()
  const close = () => {setKey('');setAccept(false)}
  return <div className="stack">
    <PageTitle title="Join requests" subtitle="Review online applications and their original quotes.">
      <button className="btn" onClick={()=>go('inquiries')}>Inquiries</button>
      {b.qr?.join && <button className="btn primary" onClick={()=>copy(link(b.qr.join)).then(()=>notify('Join link copied')).catch(()=>notify('Could not copy the link.',true))}><Copy size={16}/>Copy join link</button>}
    </PageTitle>
    <section className="card"><div className="tabs pad">{['pending','accepted','rejected','refund review'].map(k=><button key={k} className={status===k?'active':''} onClick={()=>setStatus(k)}>{k[0].toUpperCase()+k.slice(1)} · {b.requests.filter((r:any)=>r.status===k).length}</button>)}</div>
      {!rows.length ? <Empty title="No applications here" text="New requests arrive from your online join page."/> : rows.map((r:any)=><div className="growth-row" key={r.id}>
        <div className="growth-person"><Avatar name={r.name} photo={r.photo}/><div><strong>{r.name}</strong><small>{r.mobile} · {r.code}</small></div></div>
        <div>{r.quote.name} · {money(r.total)}<small>{r.source} · {fmt(r.date)} {r.time}</small></div>
        <div><Badge tone={r.claim?.status==='pending'?'warn':r.claim?.status==='confirmed'?'good':'neutral'}>{r.claim?'UPI · '+r.claim.status:'Pay at desk'}</Badge></div>
        <button className="btn small" onClick={()=>r.memberId?openMember(r.memberId):setKey(r.id)}>{r.memberId?'Open profile':'Review'}</button>
      </div>)}
    </section>
    {row && (accept ? <Admission row={row} application close={close}/> : <Review row={row} close={close} accept={()=>setAccept(true)}/>)}
  </div>
}

const fill = (template:string, args:any) => template.replace(/\{(name|gym|when|date|plan|link)\}/g,(_,k)=>args[k] || '')
function Schedule({close}:any) {
  const { b,busy,user,today,run,link } = useApp()
  const config = b.settings.growth || {}
  const [before,setBefore] = useState(config.beforeText || beforeText)
  const [after,setAfter] = useState(config.afterText || afterText)
  const sample = {name:'Anu',gym:b.name,plan:'Quarterly',link:link(b.qr.counter)}
  const reset = (hinglish=false) => {
    setBefore(hinglish?'Hi {name}, {gym} ka {plan} {date} ko khatam hoga. Renew karein: {link}':beforeText)
    setAfter(hinglish?'Hi {name}, {gym} ka {plan} {date} ko khatam ho gaya. Wapas aaiye! {link}':afterText)
  }
  return <Drawer title="Reminder settings" onClose={close}>
    <form className="stack" onSubmit={async e=>{
      const v = values(e)
      if(await run('growth.schedule',{...v,beforeText:before,afterText:after,ownerSummary:!!v.ownerSummary},'Schedule recalculated')) close()
    }}>
      <h3>Renewal milestones</h3>
      <div className="form-grid">
        <Field label="Days before expiry"><input required name="before" defaultValue={(config.before || [7,3]).join(', ')}/></Field>
        <Field label="Days after expiry"><input required name="after" defaultValue={(config.after || [1,7,30]).join(', ')}/></Field>
      </div>
      <small className="muted">Use comma-separated days. Day 0 is always included. Renewals stop further outreach for the old plan.</small>
      <div className="form-grid">
        <Field label="Show expiring within · days"><input name="renewalDays" required type="number" min={1} max={365} defaultValue={b.settings.renewalDays ?? 7}/></Field>
        <Field label="Missed visits · days"><input name="riskDays" required type="number" min={1} max={365} defaultValue={b.settings.riskDays ?? 7}/></Field>
        <Field label="Quiet hours from"><input name="quietFrom" required type="time" defaultValue={config.quietFrom || '21:00'}/></Field>
        <Field label="Until"><input name="quietTo" required type="time" defaultValue={config.quietTo || '09:00'}/></Field>
      </div>
      <small className="muted">Regulars have visits on at least four days in the past 30 days. Frozen and departed members are excluded. Times use {b.timezone}.</small>
      {user.role==='owner' && <label className="growth-check"><input type="checkbox" name="ownerSummary" defaultChecked={config.ownerSummary}/>10 PM owner summary · in-app only, push not connected</label>}
      <div className="row between"><h3>Message templates</h3><div className="row"><button type="button" className="link" onClick={()=>reset(true)}>Use Hinglish</button><button type="button" className="link" onClick={()=>reset()}>Reset</button></div></div>
      <small className="muted">{'Use {name}, {gym}, {when}, {date}, {plan} and {link}.'}</small>
      <Field label="Before and on expiry"><textarea rows={3} required maxLength={800} value={before} onChange={e=>setBefore(e.target.value)}/></Field>
      <div className="growth-tint">{fill(before,{...sample,when:'ends in 3 days',date:fmt(todayPlus(today,3))})}</div>
      <Field label="After expiry"><textarea rows={3} required maxLength={800} value={after} onChange={e=>setAfter(e.target.value)}/></Field>
      <div className="growth-tint">{fill(after,{...sample,when:'expired yesterday',date:fmt(todayPlus(today,-1))})}</div>
      <button className="btn primary" disabled={busy}>Save settings</button>
    </form>
  </Drawer>
}
function milestone(job:any) {
  if (job.trigger==='dues') return 'Unpaid balances'
  if (job.trigger==='missed') return 'Missing regulars'
  if (job.trigger==='birthday') return 'Birthdays'
  const n=Math.abs(job.offset)
  return !n ? 'Ends today' : (job.offset>0?'Expired '+n+' day'+(n===1?'':'s')+' ago':'Ends in '+n+' day'+(n===1?'':'s'))
}
function messageFor(b:any,today:string,job:any,m:any,t:any,url:string) {
  if (job.trigger==='dues') {
    const sum = b.bills.filter((bill:any)=>bill.memberId===m.id && !bill.void).reduce((n:number,x:any)=>n+x.total,0)
    const paid = b.payments.filter((p:any)=>p.memberId===m.id).reduce((n:number,x:any)=>n+x.amount,0)
    return 'Hi '+m.name+', a friendly reminder that '+money(Math.max(0,sum-paid))+' is due at '+b.name+'. You can pay at the desk or here: '+url
  }
  if (job.trigger==='missed') return 'Hi '+m.name+', we miss seeing you at '+b.name+'! Is there anything we can do to help you get back into your routine?'
  if (job.trigger==='birthday') return 'Happy birthday, '+m.name+'! Wishing you a wonderful year ahead from all of us at '+b.name+'.'
  const config = b.settings.growth || {}
  const template = job.offset > 0 ? (config.afterText || afterText) : (config.beforeText || beforeText)
  const offer = activeOffer(b,today)
  const eligible = offer?.discount && t?.type==='Gym' && job.offset <= 0 && -job.offset <= b.settings.renewalDays
  return fill(template,{name:m.name,plan:t?.name,gym:b.name,link:url,when:milestone(job).toLowerCase(),date:t ? fmt(t.end) : ''}) +
    (eligible ? '\n'+offer.text+' · '+offer.discount+'% off the renewal fee.' : '')
}
function Message({entry,close}:any) {
  const { b,busy,today,run,notify,link } = useApp()
  const {job,member,term} = entry
  const [draft,setDraft] = useState(()=>messageFor(b,today,job,member,term,link(b.qr.counter)))
  const sent = job.status==='sent'
  async function send() {
    const tab = window.open('about:blank','_blank')
    if (!tab) {notify('Your browser blocked WhatsApp. Copy the message instead.',true);return}
    tab.opener = null
    const res = await run('growth.message',{id:job.id,intent:'open'})
    if (!res) {tab.close(); return}
    tab.location.replace(chat(member.mobile,draft))
  }
  async function mark() {
    if (await run('growth.message',{id:job.id,intent:sent?'undo':'sent'},sent?'Returned to queue':'Marked sent')) close()
  }
  return <Drawer title="Preview message" onClose={close}><div className="stack">
    <div className="growth-person"><Avatar name={member.name} photo={member.photo}/><div><strong>{member.name}</strong><small>{member.number} · {member.mobile}</small></div></div>
    <Badge tone={sent?'good':'info'}>{milestone(job)} · {job.status}</Badge>
    <Field label="WhatsApp message"><textarea rows={6} value={draft} onChange={e=>setDraft(e.target.value)}/></Field>
    <div className="muted">Opening WhatsApp does not confirm delivery. Mark sent only after sending. If WhatsApp is unavailable, copy the text.</div>
    <div className="row">
      <button className="btn" disabled={!draft.trim()} onClick={()=>copy(draft).then(()=>notify('Draft copied')).catch(()=>notify('Copy unavailable. Select the message manually.',true))}><Copy size={16}/>Copy</button>
      <button className="btn primary" disabled={busy || !draft.trim()} onClick={send}><MessageCircle size={16}/>{sent?'Send again':'Open WhatsApp'}</button>
      <button className="btn" disabled={busy} onClick={mark}><Check size={16}/>{sent?'Undo':'Mark sent'}</button>
    </div>
  </div></Drawer>
}
function Reminders() {
  const { b,today,user,go } = useApp()
  const [settings,setSettings] = useState(false)
  const [selected,setSelected] = useState('')
  const [sent,setSent] = useState(false)
  const people = new Map(b.members.map((m:any)=>[m.id,m]))
  const terms = new Map(b.terms.map((t:any)=>[t.id,t]))
  const jobs = b.jobs.filter((j:any)=>j.kind==='outreach' && j.date===today && j.channel==='whatsapp' && j.status!=='cancelled' && people.has(j.memberId))
    .map((job:any)=>({job,member:people.get(job.memberId),term:terms.get(job.termId)}))
  const pending = jobs.filter((x:any)=>x.job.status!=='sent')
  const complete = jobs.filter((x:any)=>x.job.status==='sent')
  const rows = sent ? complete : pending
  const entry = jobs.find((x:any)=>x.job.id===selected)
  const groups = new Map<string,any[]>()
  for (const x of rows) {
    const label = milestone(x.job)
    if (!groups.has(label)) groups.set(label,[])
    groups.get(label)!.push(x)
  }
  const sorted = [...groups].sort((a,c)=>{
    const priority = (j:any) => j.trigger==='expiry' ? Math.abs(j.offset) : j.trigger==='dues' ? 2 : j.trigger==='birthday' ? 3 : 10
    return priority(a[1][0].job)-priority(c[1][0].job)
  })
  const editable = can(user,'reminders.edit')
  const first = sorted[0]?.[1][0].job
  return <div className="stack">
    <PageTitle title="Reminders" subtitle={fmt(today)+' · '+b.name}>
      {can(user,'settings.edit') && <><button className="btn" onClick={()=>go('offers')}>Offers & referrals</button>
      <button className="btn" onClick={()=>setSettings(true)}><Settings2 size={16}/>Settings</button></>}
    </PageTitle>
    <Summary items={[['To send today',pending.length],['Sent today',complete.length],['Phone reminders on',b.members.filter((m:any)=>m.reminders && !m.left).length]]}/>
    <div className="row between"><div className="tabs"><button onClick={()=>setSent(false)} className={!sent?'active':''}>To send</button><button onClick={()=>setSent(true)} className={sent?'active':''}>Sent today</button></div>
      {!sent && first && editable && <button className="btn primary" onClick={()=>setSelected(first.id)}><Send size={16}/>Send next · {pending.length} left</button>}
    </div>
    {!rows.length && <section className="card"><Empty title={sent?'None marked sent today':'All caught up'} text={sent?'Messages appear here after staff confirmation.':'Only members who opted into WhatsApp are included.'}/></section>}
    {sorted.map(([label,group])=><section key={label} className="card">
      <div className="pad row"><CalendarClock size={18}/><h3>{label}</h3><Badge tone="neutral">{group.length}</Badge></div>
      {group.map(({job,member:m,term:t}:any)=><div className="growth-row" key={job.id}>
        <div className="growth-person"><Avatar name={m.name} photo={m.photo}/><div><strong>{m.name}</strong><small>{m.number} · {m.mobile}</small></div></div>
        <div>{t?.name || 'Member outreach'}<small>{t ? 'Ends '+fmt(t.end) : m.number}</small></div>
        <div><Badge tone={sent?'good':job.status==='opened'?'warn':'neutral'}>{sent?'Marked sent':job.status==='opened'?'Opened':'Ready'}</Badge></div>
        {editable && <button className="btn small" onClick={()=>setSelected(job.id)}><MessageCircle size={15}/>{sent?'Review':'Send'}</button>}
      </div>)}
    </section>)}
    {entry && <Message key={entry.job.id} entry={entry} close={()=>setSelected('')}/>}
    {settings && <Schedule close={()=>setSettings(false)}/>}
  </div>
}

function Offers() {
  const { b,today,user,run,busy,go } = useApp()
  const o = b.settings.offer || {}
  const [discount,setDiscount] = useState(o.discount ?? 10)
  const [joinDiscount,setJoinDiscount] = useState(o.joinDiscount ?? 0)
  const [bonus,setBonus] = useState(o.referralDays ?? 15)
  const [referrals,setReferrals] = useState(o.referralEnabled ?? true)
  const plans = b.plans.filter((p:any)=>p.status==='active' && p.type==='Gym')
  const [id,setId] = useState(plans[0]?.id)
  const plan = plans.find((p:any)=>p.id===id)
  const board = new Map<string,{joined:number,rewarded:number}>()
  for (const m of b.members) if (m.referrerId) {
    const record = board.get(m.referrerId) || {joined:0,rewarded:0}
    record.joined++
    if (m.reward) record.rewarded++
    board.set(m.referrerId,record)
  }
  const list = [...board].sort((a,c)=>c[1].rewarded-a[1].rewarded || c[1].joined-a[1].joined)
  if (!can(user,'settings.edit')) return <Empty title="Settings access required" text="Ask the gym owner to configure offers."/>
  return <div className="stack">
    <PageTitle title="Offers & referrals" subtitle="Set terms for this branch only.">
      {can(user,'reminders') && <button className="btn" onClick={()=>go('reminders')}>Reminders</button>}
    </PageTitle>
    <div className="grid2 growth-offers">
      <form className="card pad stack" onSubmit={async e=>{
        const v=values(e)
        await run('growth.offer',{...v,discount,joinDiscount,referralDays:bonus,active:!!v.active,referralEnabled:referrals},'Offer saved')
      }}>
        <div className="row between"><h3>Offer terms</h3><Badge tone={activeOffer(b,today)?'good':'neutral'}>{activeOffer(b,today)?'Active':'Inactive'}</Badge></div>
        <label className="growth-check"><input type="checkbox" name="active" defaultChecked={o.active}/>Enable this offer</label>
        <Field label="Public offer text"><textarea name="text" maxLength={250} defaultValue={o.text || 'Save on an early renewal and earn extra days when a friend joins.'}/></Field>
        <div className="form-grid">
          <Field label="Valid from"><input name="from" type="date" defaultValue={o.from || today}/></Field>
          <Field label="Until · optional"><input name="until" type="date" defaultValue={o.until}/></Field>
          <Field label="Early renewal · %"><input type="number" min={0} max={100} value={discount} required onChange={e=>setDiscount(e.target.value)}/></Field>
          <Field label="Online joining · %"><input type="number" min={0} max={100} value={joinDiscount} required onChange={e=>setJoinDiscount(e.target.value)}/></Field>
        </div>
        <small className="muted">Early renewals apply to Gym plans with up to {b.settings.renewalDays ?? 7} days left. Discounts apply to the fee before tax, not the joining charge.</small>
        <label className="growth-check"><input type="checkbox" checked={referrals} onChange={e=>setReferrals(e.target.checked)}/>Reward both people for a successful referral</label>
        <Field label="Extra days per person"><input type="number" value={bonus} min={1} max={90} disabled={!referrals} required onChange={e=>setBonus(e.target.value)}/></Field>
        <small className="muted">Once per referred member, on the first payment for a non-discounted Gym membership. The referrer must have an active plan. Rewards never stack with an admission discount.</small>
        <button className="btn primary" disabled={busy}>Save offer</button>
      </form>
      <div className="stack">
        <section className="card pad stack">
          <h3>Preview</h3>
          {plan ? <>
            <Field label="Example package"><select value={id} onChange={e=>setId(e.target.value)}>{plans.map((p:any)=><option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>
            <div className="row between"><span>Early renewal · before tax</span><strong>{money(plan.fee-Math.round(plan.fee*Number(discount)/100))}</strong></div>
            <div className="row between"><span>Online joining · incl. tax</span><strong>{money(promoTotal(plan,b.tax,Number(joinDiscount)))}</strong></div>
            {referrals && +bonus>0 && +bonus<=90 && <div className="growth-tint">An eligible plan ending {fmt(today)} would end {fmt(todayPlus(today,+bonus))}.</div>}
          </> : <p className="muted">Create a Gym plan to see example pricing.</p>}
        </section>
        <section className="card pad stack"><h3>Referral leaderboard</h3>
          {!list.length ? <Empty title="No referrals yet" text="Add a member number or phone when registering a new member."/> :
          list.map(([key,score])=><div className="row between" key={key}>
            <strong>{b.members.find((m:any)=>m.id===key)?.name || 'Former member'}</strong>
            <span>{score.joined} referred · {score.rewarded} rewarded</span>
          </div>)}
        </section>
      </div>
    </div>
  </div>
}
export function Growth({page,id}:{page:string,memberId?:string,id?:string}) {
  switch(page) {
    case 'trial': case 'join': return <PublicJoin key={page} trial={page==='trial'}/>
    case 'requests': return <Requests id={id}/>
    case 'inquiries': return <Inquiries id={id}/>
    case 'reminders': return <Reminders/>
    case 'offers': return <Offers/>
    default: return null
  }
}
