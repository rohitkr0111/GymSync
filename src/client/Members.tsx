import React,{useMemo,useState,useEffect} from 'react'
import {Plus,Search,ChevronRight,QrCode,UserRoundPlus,Wallet,ScanLine,Copy,Phone,MessageCircle,Ellipsis,History,Pencil,Printer,ArrowLeft,PackageCheck,CheckCircle2,ArrowUpRight,CalendarDays,Download,MoreHorizontal,KeyRound,IdCard,Pause,RefreshCw} from 'lucide-react'
import {useApp,money,fmt,diff,todayPlus,current,frozen,due,balance,time12,rupees,can,chat,sum,Drawer,Empty,Field,DateField,Badge,Avatar,Photo,QR,CopyButton,PageTitle,link,copy} from './ui'
import {directory} from './Dashboard'
import {Payments} from './Payments'
import {Training} from './Training'

function Lines({rows}:any){return <div className="lines">{rows.map(([label,value]:any,i:number)=><div className="between" key={i}><span>{label}</span><strong>{value}</strong></div>)}</div>}
function rowField(p:any,set:any,k:string){return {value:p[k]??'',onChange:(e:any)=>set({...p,[k]:e.target.value})}}
function Trainer({p,set,required=false}:any){
 const {b}=useApp()
 return <Field label={'Trainer'+(required?' *':'')}><select required={required} {...rowField(p,set,'trainerId')}><option value="">Unassigned</option>{b.staff.filter((s:any)=>s.role==='trainer'&&s.active).map((s:any)=><option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
}
function Basics({p,set,edit}:any){
 const {user,b}=useApp(),bind=(k:string)=>rowField(p,set,k)
 return <div className="stack">
 <div className="form-grid"><Field label="Full name *"><input {...bind('name')} required maxLength={100} autoComplete="off"/></Field><Field label={'Mobile ('+(b.dial||'+91')+') *'}><input {...bind('mobile')} required type="tel" placeholder="10-digit number" autoComplete="off"/></Field></div>
 {!edit&&p.mobile&&b.members.some((m:any)=>m.mobile===p.mobile)&&<div className="alert bad">This mobile is already registered. Open the existing member instead.</div>}
 <details open={edit||undefined}><summary>Contact, trainer & personal details</summary><div className="form-grid section-space">
 <div className="full"><Photo value={p.photo} onChange={(photo:string)=>set({...p,photo})}/></div>
 <Field label="Gender"><select {...bind('gender')}><option value="">Not specified</option>{['Woman','Man','Non-binary','Other'].map(x=><option key={x}>{x}</option>)}</select></Field>
 <DateField label="Date of birth" value={p.birth} onChange={(birth:string)=>set({...p,birth})}/>
 <Field label="Email"><input type="email" {...bind('email')}/></Field><Field label="Emergency phone"><input type="tel" {...bind('emergency')}/></Field>
 <Field label="Address"><input {...bind('address')}/></Field><Field label="Goal"><input {...bind('goal')}/></Field>
 {can(user,'clients.edit')&&<Trainer p={p} set={set}/>}
 {!edit&&<Field label="Referrer number or mobile"><input {...bind('referrer')}/></Field>}
 {user.role==='owner'&&<><Field className="full" label="Restricted health notes"><textarea {...bind('medical')}/></Field>{p.medical&&<label className="row full"><input type="checkbox" required checked={!!p.consent} onChange={e=>set({...p,consent:e.target.checked})}/>Member consented to storing health notes</label>}</>}
 <label className="row full"><input type="checkbox" checked={!!p.whatsapp} onChange={e=>set({...p,whatsapp:e.target.checked})}/>Member agrees to WhatsApp reminders</label>
 </div></details></div>
}
function Welcome({result,onClose,another}:any){
 const {b,openMember,openReceipt}=useApp(),m=b.members.find((x:any)=>x.id===result.memberId)
 if(!m)return null
 const url=link(m.card),text='Welcome to '+b.name+', '+m.name+'! Your member number is '+m.number+'. Open '+url+(result.pin?' · Setup PIN: '+result.pin+' (valid 30 minutes). Change it after verification.':'')
 return <Drawer title="Member registered" onClose={onClose}><div className="stack">
 <div className="row"><Avatar name={m.name} size={54} photo={m.photo}/><div><h2>{m.name}</h2><small>{m.number} · {m.mobile}</small></div></div>
 <div className="alert"><CheckCircle2 size={18}/> Saved · {money(balance(b,m))} outstanding</div>
 {result.paymentId&&<button className="btn primary" onClick={()=>openReceipt(result.paymentId)}><Printer/>View receipt</button>}
 <h3>Welcome message</h3><p className="card pad wrap-text">{text}</p>
 <div className="row"><a className="btn" href={chat(m,text)} target="_blank" rel="noreferrer">WhatsApp</a><CopyButton value={url}/></div>
 <div className="row"><button className="btn primary" onClick={()=>{onClose();openMember(m.id)}}>Open profile</button>{another&&<button className="btn" onClick={another}><Plus/>Add another</button>}</div>
 </div></Drawer>
}
export function Admission({memberId,billId,onClose}:any){
 const {b,user,today,run,busy,openReceipt,notify}=useApp()
 const bill=b.bills.find((x:any)=>x.id===billId),m=b.members.find((x:any)=>x.id===(memberId||bill?.memberId)),renew=!!memberId
 const blank={method:'Cash',date:today,trainerId:m?.trainerId||'',planId:'',discount:'',start:'',amount:'',mode:bill?'Full':'Pay later'}
 const [p,set]=useState<any>(blank),[result,finish]=useState<any>(),bind=(k:string)=>rowField(p,set,k)
 const plan=b.plans.find((x:any)=>x.id===p.planId),existing=b.terms.filter((t:any)=>t.memberId===memberId)
 const last=existing.filter((t:any)=>t.type===plan?.type&&!t.cancelled).sort((a:any,z:any)=>z.end.localeCompare(a.end))[0]
 const start=p.start||(last&&last.end>=today?todayPlus(last.end,1):today),end=plan?todayPlus(start,plan.days-1):''
 const fee=plan?.fee||0,joining=existing.length?0:plan?.joining||0,discount=rupees(p.discount),tax=Math.round((fee+joining-discount)*b.tax/100)
 const total=bill?due(b,bill):fee+joining-discount+tax,amount=p.mode==='Full'?total:p.mode==='Partial'?rupees(p.amount):0
 const valid=amount>=0&&total>=amount&&(!renew||!!plan)&&(!(bill||plan)||p.mode!=='Partial'||amount>0)
 async function submit(e:any){
  e.preventDefault()
  if(!valid)return
  const data={...p,memberId,billId,start,discount,amount}
  const out=await run(bill?'collect':renew?'sell':'admit',data)
  if(!out)return
  if(renew||bill){onClose();if(out.paymentId)openReceipt(out.paymentId);else notify('Membership saved · '+money(total)+' due')}
  else finish(out)
 }
 if(result)return <Welcome result={result} onClose={onClose} another={()=>{finish(null);set(blank)}}/>
 return <Drawer title={bill?'Collect payment':renew?'Renew / new plan':'New member'} onClose={onClose} wide={!bill} footer={<>{(bill||plan)&&<strong className="sticky-balance">{money(total-amount)} due</strong>}<button className="btn" onClick={onClose}>Cancel</button><button className="btn primary" disabled={busy||!valid} form="admission" type="submit">{busy?'Saving…':bill?'Collect '+money(amount):renew?'Save plan':'Save member'}</button></>}>
 <form className="stack" id="admission" onSubmit={submit}>
 {m?<div className="row"><Avatar name={m.name} photo={m.photo}/><div><h3>{m.name}</h3><small>{m.number} · {m.mobile}</small></div></div>:<Basics p={p} set={set}/>}
 {bill?<><h2>{bill.title}</h2><Lines rows={[[fmt(bill.date),money(bill.total)],['Previously paid',money(bill.total-total)],['Outstanding',money(total)]]}/></>:can(user,'billing.edit')&&<>
 <hr className="divider"/><Field label={renew?'Select plan *':'Membership plan'}><select value={p.planId} required={renew} onChange={e=>set({...p,planId:e.target.value,start:'',discount:'',mode:e.target.value?'Full':'Pay later',amount:''})}><option value="">{renew?'Choose a plan':'No plan · Register only'}</option>{b.plans.filter((x:any)=>x.status==='active').map((x:any)=><option key={x.id} value={x.id}>{x.name} · {x.days} days · {money(x.fee)}</option>)}</select></Field>
 {plan&&<><div className="form-grid"><DateField label="Start date" required value={start} onChange={(start:string)=>set({...p,start})}/><Field label="End date"><div className="readonly">{fmt(end)} · {plan.days} days</div></Field>
 {plan.type==='PT'&&<Trainer p={p} set={set} required/>}
 {can(user,'plans.edit')&&<Field label="Discount (₹)"><input type="number" min={0} max={(fee+joining)/100} step=".01" placeholder="0" {...bind('discount')}/></Field>}</div>
 {last&&last.end>=start&&<div className="alert bad">Current term ends {fmt(last.end)}. Start after this date.</div>}
 <Lines rows={[[plan.name,money(fee)],['Admission fee',money(joining)],...discount?[['Discount','−'+money(discount)]]:[],...tax?[['Tax',money(tax)]]:[],['Total payable',money(total)]]}/></>}
 </>}
 {(bill||plan)&&<>
 <div className="seg">{(bill?['Full','Partial']:['Full','Partial','Pay later']).map(x=><button type="button" key={x} aria-pressed={p.mode===x} className={p.mode===x?'active':''} onClick={()=>set({...p,mode:x})}>{x}</button>)}</div>
 {p.mode!=='Pay later'&&<div className="form-grid">
 {p.mode==='Partial'&&<Field label="Amount received (₹)"><input required type="number" step=".01" min=".01" max={total/100} {...bind('amount')}/></Field>}
 <Field label="Payment method"><select {...bind('method')}>{['Cash','UPI','Card','Bank'].map(x=><option key={x}>{x}</option>)}</select></Field>
 <DateField label="Payment date" value={p.date} required onChange={(date:string)=>set({...p,date})}/><Field label="Transaction reference (optional)"><input {...bind('reference')}/></Field><Field label="Payment note"><input {...bind('note')}/></Field></div>}
 <div className={'alert between '+(valid?'':'bad')}><span>Paid now <strong>{money(amount)}</strong></span><span>Balance due <strong>{money(total-amount)}</strong></span></div></>}
 </form></Drawer>
}
export function Plans(){
 const {b,starterPlans,run,busy,can:unused,user}=useApp()
 const [p,set]=useState<any>(),bind=(k:string)=>rowField(p,set,k),edit=can(user,'plans.edit')
 function show(x:any={name:'',fee:0,joining:0,freeze:0,sessions:0,days:30,status:'active',type:'Gym',online:true,renew:true}){set({...x,fee:x.fee/100,joining:x.joining/100})}
 const save=async(e:any)=>{e.preventDefault();const res=await run('plan.save',{...p,days:+p.days,freeze:+p.freeze,sessions:+p.sessions,fee:rupees(p.fee),joining:rupees(p.joining)},'Plan saved');if(res)set(null)}
 return <><PageTitle title="Plans" subtitle="Memberships and personal training">{edit&&<button className="btn primary" onClick={()=>show()}><Plus/>Create plan</button>}</PageTitle><div className="stack">
 {edit&&<section className="card pad stack"><h2>Quick add</h2><div className="row">{starterPlans.map((x:any)=><button className="btn" key={x.name} onClick={()=>show(x)}><Plus/>{x.name} · {money(x.fee)}</button>)}</div></section>}
 <div className="card table-wrap">{b.plans.length?<table><thead><tr>{['Plan','Duration','Fee','Joining','Freeze','Status',''].map(x=><th key={x}>{x}</th>)}</tr></thead><tbody>{b.plans.map((x:any)=><tr key={x.id}><td><strong>{x.name}</strong><small>{x.type==='PT'?x.sessions+' sessions':'Gym'}</small></td><td>{x.days} days</td><td>{money(x.fee)}</td><td>{money(x.joining)}</td><td>{x.freeze} days</td><td><Badge tone={x.status==='active'?'good':'neutral'}>{x.status}</Badge></td><td>{edit&&<div className="actions"><button className="btn small" onClick={()=>show(x)}>Edit</button><button className="icon-btn" aria-label={'Duplicate '+x.name} onClick={()=>show({...x,id:undefined,name:x.name+' copy',status:'draft'})}><Copy/></button></div>}</td></tr>)}</tbody></table>:<Empty title="Choose a quick-add plan to get started" text="Review the sample price and rules before saving."/>}</div>
 </div>{p&&<Drawer title={p.id?'Edit plan':'Create plan'} onClose={()=>set(null)}><form className="stack" onSubmit={save}><Field label="Plan name"><input required {...bind('name')}/></Field><div className="form-grid">
 <Field label="Type"><select {...bind('type')}><option>Gym</option><option value="PT">Personal Training</option></select></Field><Field label="Status"><select {...bind('status')}>{['active','hidden','draft','retired'].map(s=><option key={s}>{s}</option>)}</select></Field>
 {Object.entries({days:'Duration (days)',fee:'Plan fee (₹)',joining:'Admission fee (₹)',freeze:'Maximum freeze days',...p.type==='PT'?{sessions:'PT sessions'}:{}}).map(([k,label])=><Field label={label} key={k}><input type="number" required min={k==='days'||k==='sessions'?1:0} step={['fee','joining'].includes(k)?'.01':1} {...bind(k)}/></Field>)}</div>
 {['online','renew'].map(k=><label className="row" key={k}><input type="checkbox" checked={p[k]} onChange={e=>set({...p,[k]:e.target.checked})}/>{k==='online'?'Available for online joining':'Allow online renewal'}</label>)}
 <small>Changes apply to future sales only. Existing terms and receipts keep their original prices.</small><button className="btn primary" disabled={busy}>Save plan</button>{p.id&&p.status==='draft'&&<button className="btn danger" type="button" onClick={async()=>{if(confirm('Delete this unused draft?')&&await run('plan.delete',{id:p.id},'Draft deleted'))set(null)}}>Delete draft</button>}</form></Drawer>}</>
}
export function Members({filter='All'}:any){
 const {b,user,today,go,openMember,newMember}=useApp()
 const rows=useMemo(()=>directory(b,today),[b,today]),requests=b.requests.filter((x:any)=>x.status==='pending').length
 const key='members:'+b.id+':'+filter
 const [q,set]=useState(sessionStorage.getItem(key)||''),[page,turn]=useState(Number(sessionStorage.getItem(key+':page')||0))
 const filtered=rows.filter((r:any)=>(filter==='Recently expired'?r.status==='Expired'&&r.left>=-30:r.flags.includes(filter))&&[r.m.name,r.m.mobile,r.m.number].join(' ').toLowerCase().includes(q.toLowerCase().trim()))
 const filters=['All','Active','Expiring','Expired','Dues','At risk','Frozen','Birthdays','No plan','Left']
 const n=Math.min(page,Math.max(0,Math.ceil(filtered.length/25)-1))
 function paginate(v:number){turn(v);sessionStorage.setItem(key+':page',String(v))}
 return <><PageTitle title="Members" subtitle={rows.length+' registered · '+b.name}>
 {can(user,'imports')&&<button className="btn" onClick={()=>go('imports')}>Import</button>}
 {can(user,'inquiries')&&<button className="btn" onClick={()=>go('requests')}>Join requests ({requests})</button>}
 {can(user,'members.edit')&&<button className="btn primary" onClick={newMember}><Plus/>New member</button>}</PageTitle>
 <div className="stack">{requests>0&&<div className="alert between">{requests} join requests waiting for review<button className="link" onClick={()=>go('requests')}>Review</button></div>}
 <div className="card"><div className="pad"><input type="search" aria-label="Find member" placeholder="Search name, mobile or member number" value={q} onChange={e=>{set(e.target.value);sessionStorage.setItem(key,e.target.value);paginate(0)}}/></div>
 <div className="tabs padded-tabs">{[...filters,...filters.includes(filter)?[]:[filter]].map(x=><button key={x} className={x===filter?'active':''} onClick={()=>go('members',x)}>{x} <span>{x==='Recently expired'?filtered.length:rows.filter((r:any)=>r.flags.includes(x)).length}</span></button>)}</div>
 {!filtered.length?<Empty title="No matching members" text="Try another filter, or add a member."/>:<div className="table-wrap"><table className="member-table"><thead><tr><th>Member</th><th>Plan</th><th>Status</th><th>Last visit</th><th className="right">Due</th><th/></tr></thead><tbody>{filtered.slice(n*25,n*25+25).map(({m,t,left,last,status,amount}:any)=><tr key={m.id}><td><button className="person row" onClick={()=>openMember(m.id)}><Avatar name={m.name} photo={m.photo}/><span>{m.name}<small>{m.number} · {m.mobile}</small></span></button></td><td>{t?.name||'—'}<small>{t?left===0?'Ends today':left<0?-left+' days overdue':left+' days left':''}</small></td><td><Badge tone={status==='Active'?'good':status==='Expired'?'bad':'neutral'}>{status}</Badge></td><td>{fmt(last)}</td><td className={'right '+(amount>0?'negative':'')}>{money(amount)}</td><td className="right"><a aria-label={'WhatsApp '+m.name} className="icon-btn" href={chat(m)} target="_blank" rel="noreferrer"><MessageCircle/></a><button className="icon-btn" aria-label={'Open '+m.name} onClick={()=>openMember(m.id)}><ChevronRight/></button></td></tr>)}</tbody></table></div>}
 <div className="between pad"><small>{filtered.length} members · Page {n+1} of {Math.max(1,Math.ceil(filtered.length/25))}</small><div className="actions"><button disabled={!n} className="btn small" onClick={()=>paginate(n-1)}>Previous</button><button disabled={(n+1)*25>=filtered.length} className="btn small" onClick={()=>paginate(n+1)}>Next</button></div></div>
 </div></div></>
}
function TermAction({term:t,onClose}:any){
 const {b,today,run,busy}=useApp()
 const [p,set]=useState<any>({mode:frozen(t,today)?'Resume':'Freeze',date:today,until:today,days:1,decision:'No refund'}),bind=(k:string)=>rowField(p,set,k)
 const delta=p.mode==='Freeze'?1+diff(p.until,p.date):p.mode==='Resume'?diff(p.date,t.frozenUntil)-1:p.mode==='Adjust'?Number(p.days):0
 const future=b.terms.filter((x:any)=>x.memberId===t.memberId&&x.type===t.type&&x.start>t.end&&!x.cancelled)
 return <Drawer title={'Manage '+t.name} onClose={onClose}><form className="stack" onSubmit={async e=>{e.preventDefault();if(p.mode==='Cancel'&&!confirm('Cancel access from this date? Financial adjustments are separate.'))return;if(await run('term',{...p,days:Number(p.days),termId:t.id},'Term updated'))onClose()}}>
 <Field label="Action"><select {...bind('mode')}>{['Freeze','Resume','Adjust','Cancel'].map(x=><option key={x}>{x}</option>)}</select></Field>
 {p.mode!=='Adjust'?<DateField label="Effective date" value={p.date} required onChange={(date:string)=>set({...p,date})}/>:<Field label="Days to add or subtract"><input type="number" required {...bind('days')}/></Field>}
 {p.mode==='Freeze'&&<><DateField label="Freeze through (inclusive)" value={p.until} required onChange={(until:string)=>set({...p,until})}/><small>{t.freeze-sum(t.freezes||[],'days')} freeze days available</small></>}
 {p.mode==='Cancel'?<Field label="Financial decision"><select {...bind('decision')}><option>No refund</option><option>Refund separately</option><option>Review for credit</option></select></Field>:<div className="alert">New expiry: {fmt(todayPlus(t.end,delta))}{future.length>0&&<p>{future.length} following terms · contiguous dates shift by {delta} days.</p>}</div>}
 <Field label="Reason"><textarea required {...bind('reason')}/></Field><button className="btn primary" disabled={busy}>Apply change</button></form></Drawer>
}
export function Member({id}:any){
 const {b,user,today,go,sell,run,collect,openReceipt,notify,busy}=useApp()
 const [tab,choose]=useState('History'),[modal,show]=useState<any>(),[edit,set]=useState<any>(),[reset,pin]=useState('')
 const item=directory(b,today).find((x:any)=>x.m.id===id)
 if(!item)return <Empty title="Member not found" text="This profile is unavailable in this branch."/>
 const {m,t,status,amount,last,left}=item
 const own=(x:any)=>x.memberId===m.id,bills=b.bills.filter(own),unpaid=bills.filter((x:any)=>due(b,x)>0),payments=b.payments.filter(own),terms=b.terms.filter(own).sort((x:any,y:any)=>x.start.localeCompare(y.start)),visits=b.visits.filter((x:any)=>own(x)&&!x.void)
 const history:any[]=[{title:'Registered',date:m.joined,detail:m.number},...b.events.filter(own),...terms.flatMap((x:any,i:number)=>{
  const prev=terms.slice(0,i).filter((p:any)=>p.type===x.type).at(-1)
  return [...prev&&diff(x.start,prev.end)>1?[{date:x.start,title:(diff(x.start,prev.end)-1)+' days away'}]:[],{date:x.start,title:x.name+(prev?' · Renewal':' · Started'),detail:fmt(x.start)+' – '+fmt(x.end)+(x.importId?' · Imported':'')}]
 }),...payments.map((x:any)=>({date:x.date,time:x.time,title:(x.kind==='payment'?'Payment':x.kind||'Payment')+' · '+money(x.amount),detail:[x.method,x.receipt,x.reference,x.legacy?'Imported':''].filter(Boolean).join(' · '),paymentId:x.id})),...bills.filter((x:any)=>x.category==='Shop').map((x:any)=>({date:x.date,title:'Shop · '+x.title,detail:money(x.total)+(x.returned?' · Returned':'')})),...visits.map((x:any)=>({date:x.date,time:x.time,title:'Checked in',detail:x.source}))].sort((a,z)=>(z.date+(z.time||'')).localeCompare(a.date+(a.time||'')))
 const close=()=>{show(null);pin('')}
 const outstanding=()=>unpaid.length===1?collect(unpaid[0].id):show('dues')
 const url=link(m.card),trainer=b.staff.find((x:any)=>x.id===m.trainerId)
 const welcome='Welcome to '+b.name+', '+m.name+'! '+m.number+' · '+url+(reset?' · Setup PIN: '+reset+' (30 minutes). Change it after verification.':'')
 return <div className="stack"><div><button className="link" onClick={()=>historyBack(go)}><ArrowLeft/>Members</button></div>
 <div className="card pad stack"><div className="between"><div className="row"><Avatar name={m.name} photo={m.photo} size={60}/><div><div className="row"><h2>{m.name}</h2><Badge tone={status==='Active'?'good':'neutral'}>{status}</Badge>{amount>0&&<Badge tone="warn">{money(amount)} due</Badge>}</div><small>{m.number} · {m.mobile} · Joined {fmt(m.joined)}</small></div></div>
 <div className="actions">{can(user,'billing.edit')&&<>{!m.left&&<button className="btn" onClick={()=>sell(id)}>Renew / new plan</button>}{amount>0&&<button className="btn primary" onClick={outstanding}>Collect {money(amount)}</button>}</>}</div></div>
 <div className="between"><div className="actions">
 {can(user,'checkin.edit')&&<button className="btn small" onClick={()=>run('training.checkin',{memberId:id},'Checked in')}><ScanLine/>Check in</button>}
 <a className="btn small" href={'tel:'+m.mobile}><Phone/>Call</a><a className="btn small" href={chat(m)} target="_blank" rel="noreferrer"><MessageCircle/>WhatsApp</a><button className="btn small" onClick={()=>show('card')}><QrCode/>Member card</button></div><small>Paid {money(sum(payments))} · Last visit {fmt(last)}</small></div>
 </div>
 <div className="tabs">{['History','Plans','Payments','Attendance','Progress','Workout & Diet','Details'].map(x=><button key={x} onClick={()=>choose(x)} className={tab===x?'active':''}>{x}</button>)}</div>
 {tab==='History'&&<div className="profile-layout"><div className="card pad stack"><h2>Member timeline</h2><small>{terms.length} terms · {visits.length} visits · First visit {fmt(visits.map((x:any)=>x.date).sort()[0])}</small>
 {history.map((x:any,i:number)=><div key={i} className="history-item"><div><strong>{x.title}</strong><small>{x.detail}</small></div><div className="right"><small>{fmt(x.date)} {x.time&&time12(x.time)}</small>{x.paymentId&&<button className="link" onClick={()=>openReceipt(x.paymentId)}>Receipt</button>}</div></div>)}</div>
 <div className="stack"><div className="card pad stack"><h2>Plan summary</h2>{t?<><strong>{t.name}</strong><p>{fmt(t.start)} – {fmt(t.end)}</p><Badge tone="good">{left<0?'Expired':left===0?'Ends today':left+' days left'}</Badge></>:<small>No membership assigned</small>}<small>Trainer · {trainer?.name||'Unassigned'}</small>{unpaid.map((x:any)=><button key={x.id} className="link" onClick={()=>collect(x.id)}>{x.title} · {money(due(b,x))} due</button>)}</div>
 <button className="card pad stack qr-card" onClick={()=>show('card')}><QR value={url} size={133}/><strong>Member QR · {m.number}</strong></button></div></div>}
 {tab==='Plans'&&<><div className="card pad stack">{terms.length===0&&<Empty title="No plans"/>}{terms.map((x:any)=><div className="between history-item" key={x.id}><div><h3>{x.name}</h3><small>{fmt(x.start)} – {fmt(x.end)} · {money(x.fee)}</small>{x.cancelled&&<small>Cancelled {fmt(x.cancelled)} · {x.decision}</small>}</div>{!x.cancelled&&can(user,'plans.edit')&&<button className="btn" onClick={()=>show(x)}>Manage term</button>}</div>)}</div>{terms.some((x:any)=>x.type==='PT')&&<Training page="pt" memberId={id}/>}</>}
 {tab==='Payments'&&<Payments memberId={id}/>}
 {['Attendance','Progress','Workout & Diet'].includes(tab)&&<Training page={tab==='Workout & Diet'?'workout':tab.toLowerCase()} memberId={id}/>}
 {tab==='Details'&&<div className="card pad stack"><Lines rows={Object.entries({Mobile:m.mobile,Email:m.email,Gender:m.gender,Birthday:fmt(m.birth),Address:m.address,Emergency:m.emergency,Goal:m.goal,Trainer:trainer?.name,Referrer:b.members.find((r:any)=>r.id===m.referrerId)?.name,...m.medical?{'Health notes':m.medical}:{}}).map(([k,v])=>[k,v||'—'])}/>{can(user,'members.edit')&&<div className="actions"><button className="btn primary" onClick={()=>{set({...m});show('edit')}}>Edit details</button>{m.left?<><button className="btn" onClick={()=>run('member.return',{memberId:id},'Member reactivated')}>Reactivate</button>{user.role==='owner'&&<button className="btn danger" onClick={()=>confirm('Permanently anonymize the profile? Accounting entries remain.')&&run('member.anonymize',{memberId:id},'Profile anonymized')}>Anonymize profile</button>}</>:<button className="btn danger" onClick={()=>show('leave')}>Mark as left</button>}</div>}</div>}
 {modal==='card'&&<Drawer title="Member QR & access" onClose={close}><div className="stack"><div className="stack qr-card"><Avatar name={b.name} photo={b.logo}/><h2>{b.name}</h2><QR value={url} size={230}/><strong>{m.name} · {m.number}</strong></div><div className="row no-print"><CopyButton value={url}/><a href={url} target="_blank" className="btn">Open</a><button className="btn" onClick={()=>window.print()}>Print</button></div>
 <div className="stack no-print"><p className="alert wrap-text">{welcome}</p><a href={chat(m,welcome)} className="btn" target="_blank" rel="noreferrer">WhatsApp welcome</a>{can(user,'members.edit')&&<><button className="btn" onClick={async()=>{if(!confirm('Replace the current PIN and sign out existing devices?'))return;const r=await run('member.pin',{memberId:id});if(r)pin(r.pin)}}>Issue setup PIN</button><button className="btn danger" onClick={()=>confirm('Invalidate this QR and old private sessions?')&&run('member.card',{memberId:id},'Card replaced')}>Replace QR</button></>}</div></div></Drawer>}
 {modal==='dues'&&<Drawer title="Choose a bill" onClose={close}><div className="stack">{unpaid.map((x:any)=><button key={x.id} className="btn" onClick={()=>{close();collect(x.id)}}>{x.title} · {fmt(x.date)} · {money(due(b,x))}</button>)}</div></Drawer>}
 {modal==='edit'&&<Drawer title="Edit details" wide onClose={close}><form className="stack" onSubmit={async e=>{e.preventDefault();if(await run('member.edit',{...edit,memberId:id},'Details updated'))close()}}><Basics p={edit} set={set} edit/><button className="btn primary" disabled={busy}>Save changes</button></form></Drawer>}
 {modal==='leave'&&<Drawer title="Mark as left" onClose={close}><form className="stack" onSubmit={async e=>{e.preventDefault();if(await run('member.leave',{...Object.fromEntries(new FormData(e.currentTarget)),memberId:id},'Departure recorded'))close()}}><Field label="Last day"><input name="date" type="date" required defaultValue={today} max={today}/></Field><Field label="Reason"><textarea required name="reason"/></Field><button className="btn danger">Confirm departure</button></form></Drawer>}
 {modal?.id&&<TermAction term={modal} onClose={close}/>}
 </div>
}
function historyBack(go:any){if(history.state?.internal&&history.length>1)history.back();else go('members')}
