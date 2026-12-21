import React,{useMemo,useState} from 'react'
import {Users,ScanLine,Wallet,Clock3,CalendarDays,Plus,ChevronRight,ArrowUpRight,CalendarClock,MessageSquareText,BellRing,IndianRupee,ShieldCheck,UserRoundMinus,Cake,UserRoundX,Check,CheckCircle2,ChevronDown,ChevronUp,CalendarCheck2,ContactRound} from 'lucide-react'
import {useApp,can,money,fmt,valid,frozen,due,sum,todayPlus,diff,Avatar,Badge,PageTitle,Empty,time12} from './ui'

export function directory(b:any,today:string){
 const terms=new Map(),bills=new Map(),paid=new Map(),visits=new Map(),counts=new Map()
 for(const p of b.payments)paid.set(p.billId,(paid.get(p.billId)||0)+p.amount)
 for(const x of b.bills)if(!x.void)bills.set(x.memberId,(bills.get(x.memberId)||0)+x.total-(paid.get(x.id)||0))
 for(const v of b.visits)if(!v.void){if(v.date>(visits.get(v.memberId)||''))visits.set(v.memberId,v.date);if(diff(today,v.date)<30)counts.set(v.memberId,(counts.get(v.memberId)||0)+1)}
 for(const t of b.terms)if(!t.cancelled||t.cancelled>today){
  const prev=terms.get(t.memberId),score=(x:any)=>(valid(x,today)?10:0)+(x.type==='Gym'?2:0)
  if(!prev||score(t)>score(prev)||score(t)===score(prev)&&t.end>prev.end)terms.set(t.memberId,t)
 }
 return b.members.map((m:any)=>{
  const t=terms.get(m.id),left=t?diff(t.end,today):0,last=visits.get(m.id),amount=bills.get(m.id)||0
  const status=m.left?'Left':!t?'No plan':t.start>today?'Upcoming':left<0?'Expired':frozen(t,today)?'Frozen':'Active'
  const atRisk=status==='Active'&&counts.get(m.id)>=4&&diff(today,last)>=(b.settings.riskDays??7)
  const flags=[status,'All',amount>0&&'Dues',status==='Active'&&left<=(b.settings.renewalDays??7)&&!b.terms.some((x:any)=>x.memberId===m.id&&x.type===t.type&&x.start>t.end&&!x.cancelled)&&'Expiring',atRisk&&'At risk',!m.left&&(m.birth?.slice(5)===today.slice(5)||m.joined!==today&&m.joined?.slice(5)===today.slice(5))&&'Birthdays',m.joined===today&&'New']
  return {m,t,left,last,amount,status,flags}
 })
}
function Chart(){
 const {b,today,go}=useApp(),[period,setPeriod]=useState(7),[hover,setHover]=useState<number|null>(null),[table,showTable]=useState(false)
 const bars=Array.from({length:period},(_,i)=>{const date=todayPlus(today,i-period+1);return {date,value:sum(b.payments.filter((p:any)=>p.date===date)),day:new Date(date).toLocaleDateString('en-GB',{timeZone:'UTC',weekday:'short'})}})
 const peak=Math.max(...bars.map(x=>Math.abs(x.value)),400),raw=peak/4,scale=Math.pow(10,Math.floor(Math.log10(raw))),step=([1,1.5,2,2.5,3,4,5,6,8,10].find(n=>n*scale>=raw)||10)*scale,top=step*4,selected=hover??period-1
 return <section className="card chart"><div className="between section-head"><h2>Collections</h2><select aria-label="Collections period" value={period} onChange={e=>{setPeriod(+e.target.value);setHover(null)}}><option value={7}>Last 7 days</option><option value={14}>Last 14 days</option><option value={30}>Last 30 days</option></select></div>
 <div className="chart-total row"><strong>{money(sum(bars,'value'))}</strong><span className="muted">confirmed</span><button className="link" onClick={()=>showTable(!table)}>{table?'Show chart':'View table'}</button></div>
 {table?<div className="table-wrap chart-table"><table><thead><tr><th>Date</th><th className="right">Net collections</th></tr></thead><tbody>{bars.map(x=><tr key={x.date}><td><button className="link" onClick={()=>go('payments',x.date)}>{fmt(x.date)}</button></td><td className="right">{money(x.value)}</td></tr>)}</tbody></table></div>:<div className="plot">
 {[4,3,2,1,0].map(n=><div key={n} className="grid-line" style={{top:(4-n)*25+'%'}}><span>{n*step>=100000?'₹'+(n*step/100000)+'k':money(n*step)}</span></div>)}
 <div className="bars" onMouseLeave={()=>setHover(null)}>{bars.map((bar,i)=><button key={bar.date} className={selected===i?'bar active':'bar'} onMouseEnter={()=>setHover(i)} onFocus={()=>setHover(i)} onBlur={()=>setHover(null)} aria-label={fmt(bar.date)+' '+money(bar.value)} onClick={()=>go('payments',bar.date)}><div style={{height:Math.max(1,Math.abs(bar.value)/top*100)+'%',background:bar.value<0?'var(--danger)':undefined}}>{selected===i&&<b>{money(bar.value)}</b>}</div><span>{period===7?bar.day:!(i%Math.ceil(period/7))?Number(bar.date.slice(-2)):''}</span></button>)}</div>
 </div>}</section>
}
export function Dashboard(){
 const {b,user,today,go,openMember,newMember,notify}=useApp(),[more,setMore]=useState(false)
 const rows=useMemo(()=>directory(b,today),[b,today]),count=(k:string)=>rows.filter((x:any)=>x.flags.includes(k)).length
 const todayVisits=b.visits.filter((v:any)=>v.date===today&&!v.void).sort((a:any,z:any)=>z.time.localeCompare(a.time)),visitors=new Set(todayVisits.map((v:any)=>v.memberId)).size
 const payments=b.payments.filter((x:any)=>x.date===today)
 const pending=b.claims.filter((x:any)=>x.status==='pending').length+b.requests.filter((x:any)=>x.status==='pending'&&x.claim?.status==='pending').length
 const pendingRenew=b.renewals.filter((x:any)=>x.status==='pending').length
 const dueLeads=b.leads.filter((l:any)=>l.status==='open'&&l.next&&l.next.slice(0,10)<=today).length
 const stats:any[]=[
  ['Active members',count('Active'),rows.length+' total',count('Frozen')+' frozen',Users,'teal','members','Active','members'],
  ['Visits today',visitors,count('New')+' new joiners','',ScanLine,'blue','checkin','','checkin'],
  ['Collected today',money(sum(payments)),payments.filter((p:any)=>p.amount>0).length+' payments',money(sum(b.payments.filter((x:any)=>x.date.startsWith(today.slice(0,7)))))+' this month',Wallet,'purple','payments',today,'billing'],
  ['Outstanding dues',money(sum(rows,'amount')),count('Dues')+' members','',Clock3,'orange','members','Dues','billing']
 ].filter(x=>can(user,x[8]))
 const queue:any[]=[
  [ShieldCheck,'UPI verification',pending,'review','','orange','confirm'],
  [CalendarClock,'Expiring in '+(b.settings.renewalDays??7)+' days',count('Expiring'),'members','Expiring','blue','members'],
  [IndianRupee,'Unpaid balances',count('Dues'),'members','Dues','rose','billing'],
  [MessageSquareText,'Follow-ups due',dueLeads,'inquiries','','purple','inquiries'],
  [UserRoundMinus,'At-risk members',count('At risk'),'members','At risk','slate','members'],
  [Cake,'Birthdays & anniversaries',count('Birthdays'),'members','Birthdays','teal','members'],
  [UserRoundX,'Expired in last 30 days',rows.filter((x:any)=>x.status==='Expired'&&x.left>=-30).length,'members','Recently expired','rose','members'],
 ].filter(x=>can(user,x[6]))
 if(pendingRenew)queue.splice(1,0,[CalendarCheck2,'Renewal requests',pendingRenew,'review','','teal','confirm'])
 const subtitle=<><CalendarDays size={15}/>{new Date(today).toLocaleDateString('en-GB',{weekday:'long',timeZone:'UTC'})}, {fmt(today)}</>
 return <><PageTitle title="Dashboard" subtitle={subtitle}>{can(user,'checkin')&&<button className="btn" onClick={()=>go('checkin')}><ScanLine/>Check in</button>}{can(user,'members.edit')&&<button className="btn primary" onClick={newMember}><Plus/>New member</button>}</PageTitle>
 <div className="dash">
 {!b.demo&&user.role==='owner'&&(!b.members.length||!b.plans.length||!b.printed)&&<div className="card pad between"><div><h2>Set up {b.name}</h2><small>Prepare your front desk</small></div><div className="row">{[['Add plans','plans',b.plans.length],['Import old members','imports',b.imports.length],['Print counter QR','qr',b.printed]].map(([label,page,done]:any)=><button key={page} className="btn" onClick={()=>go(page)}>{done?<CheckCircle2/>:<Plus/>}{label}</button>)}</div></div>}
 <div className="stats">{stats.map(([label,value,meta,extra,Icon,tone,page,filter])=><button key={label} className="card stat" onClick={()=>go(page,filter)}>
  <span className="stat-top"><span className={'tile '+tone}><Icon/></span>{label}</span><strong>{value}</strong><span className="stat-meta">{meta}{extra&&<> <i/> {extra}</>}</span>
 </button>)}</div>
 <div className={'feature-grid '+(!can(user,'billing')?'single':'')}>{can(user,'billing')&&<Chart/>}<section className="card attention"><div className="between section-head"><h2>Needs attention</h2><button className="link" onClick={()=>setMore(!more)}>{more?'Show less':'View all'}{more?<ChevronUp/>:<ChevronRight/>}</button></div>
 {queue.slice(0,more?queue.length:5).map(([Icon,label,n,page,filter,tone])=><button className="queue-item" key={label} onClick={()=>go(page,filter)}><span className={'tile '+tone}><Icon/></span><span>{label}</span>{page==='review'&&n>0?<><span className="review-count">{n}</span><span className="review-btn">Review</span></>:<><b>{n}</b><ChevronRight/></>}</button>)}
 </section></div>
 {can(user,'checkin')&&<section className="card"><div className="between section-head"><div className="row"><h2>Recent check-ins</h2><span className="live"><i/>Live</span></div><button className="link" onClick={()=>go('checkin')}>View register<ChevronRight/></button></div>
 {todayVisits.length?<div className="table-wrap"><table className="recent"><thead><tr><th>Member</th><th>Plan</th><th>Check-in time</th><th>Source</th><th>Status</th><th/></tr></thead><tbody>{todayVisits.slice(0,6).map((v:any)=>{
  const data=rows.find((x:any)=>x.m.id===v.memberId);if(!data)return null
  return <tr key={v.id}><td><button className="row person" onClick={()=>openMember(v.memberId)}><Avatar name={data.m.name} photo={data.m.photo}/><span>{data.m.name}<small>{data.m.number}</small></span></button></td><td>{data.t?.name||'—'}</td><td>{time12(v.time)}</td><td>{v.source==='QR'?'QR scan':v.source==='Desk'?'Front desk':v.source}</td><td><Badge tone={v.out?'neutral':'good'}>{v.out?'Checked out':'Checked in'}</Badge></td><td className="right"><button aria-label={'Open '+data.m.name} className="icon-btn" onClick={()=>openMember(v.memberId)}><ChevronRight/></button></td></tr>
 })}</tbody></table></div>:<Empty title="No check-ins yet today" text="Visitors will appear here after check-in."/>}</section>}
 </div></>
}
