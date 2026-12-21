import { useMemo, useState } from 'react'
import { ArrowDownLeft, CircleCheck, CircleX, Copy, History, Printer, ReceiptText, Search, ShieldCheck, Share2, Wallet } from 'lucide-react'
import { useApp, money, rupees, fmt, todayPlus, due, can, time12, sum, Avatar, Badge, DateField, Drawer, Empty, Field, PageTitle, copy, link, chat, initials } from './ui'
import './payments.css'

const kinds:Record<string,string>={payment:'Payment',refund:'Refund',reversal:'Reversal'}
const methods=['Cash','UPI','Card','Bank']
const order=(a:any,z:any)=>(z.date+z.time).localeCompare(a.date+a.time)
const rowTime=(r:any)=>fmt(r.date)+(r.legacy?' · Imported':r.time?' · '+time12(r.time):'')

function HistoryRows({rows,embedded=false}:{rows:any[],embedded?:boolean}) {
  const {b,user,openMember,openReceipt}=useApp()
  const [limit,setLimit]=useState(30)
  const members=useMemo(()=>new Map<string,any>(b.members.map((m:any)=>[m.id,m])),[b.members])
  const bills=useMemo(()=>new Map<string,any>(b.bills.map((x:any)=>[x.id,x])),[b.bills])
  if(!rows.length)return <Empty title="No matching payments" text={embedded?'Receipts will appear once a payment is recorded.':'Try a different date range, category or method.'}/>
  return <><div className="table-wrap pay-table"><table><thead><tr>
    <th>Receipt</th>{!embedded&&<th>Member</th>}<th>For</th><th>Method</th><th className="right">Amount</th><th><span className="sr-only">Print</span></th>
  </tr></thead><tbody>{rows.slice(0,limit).map((p:any)=>{
    const m=members.get(p.memberId)||p.person, bill=bills.get(p.billId)
    return <tr key={p.id}>
      <td className="pay-ref"><button className="link" onClick={()=>openReceipt(p.id)}>{p.receipt}</button><small>{rowTime(p)}</small></td>
      {!embedded&&<td className="pay-person">{m&&can(user,'members')&&members.has(p.memberId)?<button className="row pay-name" onClick={()=>openMember(p.memberId)}><Avatar name={m.name} photo={m.photo} size={32}/><span>{m.name}<small>{m.number}</small></span></button>:m?.name||'Walk-in'}</td>}
      <td className="pay-purpose">{bill?.title||'Receipt'}{p.kind!=='payment'&&<small className="negative">{kinds[p.kind]}</small>}</td>
      <td className="pay-method">{p.method}{p.reference&&<small>{p.reference}</small>}</td>
      <td className={'right pay-amount '+(p.amount<0?'negative':'')}><b>{money(p.amount)}</b></td>
      <td className="right pay-open"><button className="icon-btn" aria-label={'View or print '+p.receipt} onClick={()=>openReceipt(p.id)}><Printer/></button></td>
    </tr>
  })}</tbody></table></div>
  {rows.length>limit&&<div className="pad"><button className="btn" onClick={()=>setLimit(limit+30)}>Show more · {rows.length-limit} remaining</button></div>}</>
}

export function Payments({filter,memberId}:{filter?:string,memberId?:string}) {
  const {b,user,today,go,collect}=useApp()
  const selected=filter&&/^\d{4}-\d\d-\d\d$/.test(filter)?filter:''
  const month=today.slice(0,7)+'-01'
  const [from,setFrom]=useState(selected||month), [to,setTo]=useState(selected||today)
  const [q,search]=useState(''), [method,setMethod]=useState(''), [category,setCategory]=useState('')
  const member=memberId&&b.members.find((m:any)=>m.id===memberId)
  const rows=useMemo(()=>{
    const bills=new Map<string,any>(b.bills.map((x:any)=>[x.id,x]))
    const people=new Map<string,any>(b.members.map((x:any)=>[x.id,x]))
    const term=q.toLowerCase().trim()
    return [...b.payments].reverse().filter((p:any)=>{
      if(memberId)return p.memberId===memberId
      if(p.date<from||p.date>to||method&&p.method!==method||category&&bills.get(p.billId)?.category!==category)return false
      if(!term)return true
      const m=people.get(p.memberId)||p.person
      return [m?.name||'Walk-in',m?.mobile,m?.number,p.reference,p.receipt].join(' ').toLowerCase().includes(term)
    }).sort(order)
  },[b,memberId,from,to,q,method,category])
  const pending=b.claims.filter((r:any)=>r.status==='pending').length
  const outstanding=memberId?b.bills.filter((x:any)=>x.memberId===memberId&&due(b,x)>0):[]
  if(memberId)return <div className="stack pay-workspace">
    {outstanding.length>0&&<section className="card pad stack"><h2>Open bills</h2>{outstanding.map((x:any)=>{
      const left=due(b,x)
      return <div className="between pay-bill" key={x.id}><div><b>{x.title}</b><small>{fmt(x.date)} · {money(x.total-left)} of {money(x.total)} paid</small></div>
        <div className="row">{can(user,'billing.edit')?<button className="btn primary small" onClick={()=>collect(x.id)}>Collect {money(left)}</button>:<Badge tone="warn">{money(left)} due</Badge>}
        {member?.mobile&&user.role!=='member'&&member.whatsapp&&<a className="link" href={chat(member,'Hi '+member.name+', your outstanding balance for '+x.title+' at '+b.name+' is '+money(left)+'. Please contact the desk for help.')} target="_blank" rel="noreferrer">WhatsApp</a>}</div>
      </div>
    })}</section>}
    <section className="card"><div className="between pad"><h2>Payment history</h2><b>{money(sum(rows))} lifetime net</b></div><HistoryRows rows={rows} embedded/></section>
  </div>
  function range(start:string){setFrom(start);setTo(today)}
  return <div className="pay-workspace stack">
    <PageTitle title="Payments" subtitle="Confirmed receipts, refunds and reversals.">
      {can(user,'members')&&<button className="btn" onClick={()=>go('members','Dues')}><Wallet/>Members with dues</button>}
      {can(user,'confirm')&&<button className="btn primary" onClick={()=>go('review')}><ShieldCheck/>Review UPI{pending?' · '+pending:''}</button>}
    </PageTitle>
    <section className="card pad stack">
      <div className="pay-filter-top"><div className="pay-pills">{[[today,'Today'],[month,'This month']].map(([start,label])=><button key={label} aria-pressed={from===start&&to===today} onClick={()=>range(start)}>{label}</button>)}</div>
        <div className="pay-search"><Search size={17}/><input type="search" value={q} aria-label="Find member or receipt" placeholder="Name, mobile, member no. or receipt" onChange={e=>search(e.target.value)}/></div>
      </div>
      <div className="pay-filters">
        <DateField label="From" value={from} onChange={setFrom}/><DateField label="To" value={to} onChange={setTo}/>
        <Field label="Category"><select value={category} onChange={e=>setCategory(e.target.value)}><option value="">All categories</option><option value="Gym">Membership</option><option value="PT">Personal training</option><option value="Shop">Shop</option></select></Field>
        <Field label="Method"><select value={method} onChange={e=>setMethod(e.target.value)}><option value="">All methods</option>{methods.map(x=><option key={x}>{x}</option>)}</select></Field>
      </div>
    </section>
    {!from||!to||from>to||![from,to].every(v=>Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v)?<p className="alert bad" role="alert">Enter a valid start and end date in DD/MM/YYYY order.</p>:<>
      <section className="card pay-metrics">
        <div><small>Net collections</small><strong>{money(sum(rows))}</strong><small>{rows.filter((p:any)=>p.amount>0).length} payments · {rows.filter((p:any)=>p.amount<0).length} adjustments</small></div>
        {methods.map(k=><div key={k}><small>{k}</small><b>{money(sum(rows.filter((p:any)=>p.method===k)))}</b></div>)}
      </section>
      <section className="card"><div className="between pad"><h2>Receipt register</h2><small>{fmt(from)}{from!==to?' – '+fmt(to):''}</small></div><HistoryRows rows={rows}/></section>
    </>}
  </div>
}

function Detail({label,children,emphasis=false}:any) {
  return <div className={'pay-detail'+(emphasis?' strong':'')}><span>{label}</span><b>{children}</b></div>
}

export function Receipt({id,onClose}:{id:string,onClose:()=>void}) {
  const {b,user,notify,run,busy,openReceipt}=useApp()
  const [operation,choose]=useState(''), [amount,setAmount]=useState(''), [reason,write]=useState('')
  const p=b.payments.find((x:any)=>x.id===id),bill=p&&b.bills.find((x:any)=>x.id===p.billId)
  if(!p||!bill)return <Drawer title="Receipt" onClose={onClose}><Empty title="Receipt unavailable" text="This record is not available with your current access."/></Drawer>
  const m=b.members.find((x:any)=>x.id===p.memberId), person=p.person||m, gym=p.identity||b
  const changes=b.payments.filter((x:any)=>x.originalId===id)
  const original=p.originalId&&b.payments.find((x:any)=>x.id===p.originalId)
  const remaining=p.amount+sum(changes)
  const canAdjust=can(user,'reverse')&&p.kind==='payment'&&bill.category!=='Shop'&&remaining>0&&!bill.void
  const isRefund=operation==='refund', isMember=user.role==='member'
  const type=p.kind==='payment'?'Payment receipt':kinds[p.kind]+' receipt'
  const receiptLink=(m?.card||b.qr?.counter)&&link(m?.card||b.qr.counter)
  async function share() {
    const text='Your receipt from '+gym.name+' is available in your private payment history. Sign in to view it.'
    try {
      if(navigator.share)await navigator.share({title:gym.name+' · Receipt',text,url:receiptLink})
      else {await copy(text+' '+receiptLink);notify('Sign-in link copied')}
    } catch(e:any) { if(e.name!=='AbortError')notify('Cannot share here. Print or save a PDF instead.',true) }
  }
  async function correct(e:any) {
    e.preventDefault()
    const result=await run(operation,{id,amount:isRefund?rupees(amount):remaining,reason},isRefund?'Refund recorded':'Payment reversed')
    if(result?.paymentId){choose('');write('');setAmount('');openReceipt(result.paymentId)}
  }
  const buttons=<>
    {!isMember&&person&&receiptLink&&<button className="btn" onClick={share}>{typeof navigator.share==='function'?<Share2/>:<Copy/>}Share sign-in link</button>}
    <button className="btn primary" onClick={()=>window.print()}><Printer/>Print / Save PDF</button>
  </>
  return <Drawer title={type} onClose={onClose} footer={operation?undefined:buttons}>
    <article className="pay-receipt">
      <header>{b.logo?<img src={b.logo} alt=""/>:<span>{initials(gym.name)}</span>}<div><h2>{gym.name}</h2><small>{[gym.address,gym.city].filter(Boolean).join(', ')}</small><small>{[gym.phone,gym.gst&&'GSTIN '+gym.gst].filter(Boolean).join(' · ')}</small></div></header>
      <section><div className="between"><strong>{p.legacy?'Historic receipt':type}</strong><strong>{p.receipt}</strong></div><small>{rowTime(p)}</small>{original&&<small>Original payment · {original.receipt}</small>}</section>
      <section><small>Customer</small><h3>{person?.name||'Walk-in'}</h3>{person&&<small>{[person.number,person.mobile].filter(Boolean).join(' · ')}</small>}</section>
      <section>
        {bill.items?.length?bill.items.map((x:any)=><Detail key={x.productId} label={x.name+' · '+x.quantity+' × '+money(x.price)}>{money(x.total)}</Detail>):<>
          <Detail label={bill.title}>{money(bill.fee)}</Detail>
          {bill.start&&<small>{fmt(bill.start)} – {fmt(bill.end)}</small>}
        </>}
        {!!bill.joining&&<Detail label="Admission fee">{money(bill.joining)}</Detail>}
        <Detail label="Discount">{money(-(bill.discount||0))}</Detail><Detail label="Tax">{money(bill.tax||0)}</Detail>
        <Detail label="Bill total" emphasis>{money(bill.total)}</Detail>
      </section>
      <section>
        <Detail label="Paid previously">{money(p.prior||0)}</Detail>
        <Detail label={p.kind==='payment'?'Paid now':kinds[p.kind]} emphasis>{money(p.amount)}</Detail>
        <Detail label="Method">{p.method}</Detail>
        {p.reference&&<Detail label="Reference">{p.reference}</Detail>}
        <Detail label="Balance after transaction" emphasis>{money(bill.category==='Shop'&&p.amount<0?0:p.remaining)}</Detail>
        {p.note&&<p>{p.note}</p>}
        {!p.legacy&&p.actor&&<small>Recorded by {p.actor}</small>}
      </section>
    </article>
    <div className="no-print stack pay-changes">
      {changes.length>0&&<div className="stack"><h3>Later adjustments</h3>{changes.map((x:any)=><button key={x.id} className="link" onClick={()=>openReceipt(x.id)}>{kinds[x.kind]} · {x.receipt} · {money(x.amount)}</button>)}</div>}
      {canAdjust&&!operation&&<div className="row">{remaining===p.amount&&<button className="link" onClick={()=>choose('reverse')}><History/>Reverse error</button>}<button className="link" onClick={()=>{choose('refund');setAmount(String(remaining/100))}}><ArrowDownLeft/>Record refund</button></div>}
      {canAdjust&&operation&&<form className="stack" onSubmit={correct}>
        <div className="alert bad">{isRefund?'Only record money already returned to the member. This does not transfer funds.':'This restores '+money(remaining)+' to the bill. The original receipt stays in history.'}</div>
        {isRefund&&<Field label={'Refund (₹) · maximum '+money(remaining)}><input type="number" step=".01" min=".01" max={remaining/100} inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)} required/></Field>}
        <Field label="Reason"><textarea maxLength={500} required value={reason} onChange={e=>write(e.target.value)}/></Field>
        <div className="actions"><button type="button" className="btn" onClick={()=>choose('')}>Cancel</button><button disabled={busy||!reason.trim()} className="btn danger">{isRefund?'Confirm refund':'Confirm reversal'}</button></div>
      </form>}
    </div>
  </Drawer>
}

function ReviewSheet({item,onClose}:{item:any,onClose:()=>void}) {
  const {b,run,busy,openReceipt,today}=useApp()
  const [reject,setReject]=useState(false), [reason,write]=useState(''), [checked,check]=useState(false)
  const renewal=!!item.plan
  const r=(renewal?b.renewals:b.claims).find((x:any)=>x.id===item.id)
  if(!r||r.status!=='pending')return <Drawer title="Request reviewed" onClose={onClose}><Empty title="This request is no longer pending." text="No further action is required."/></Drawer>
  const m=b.members.find((x:any)=>x.id===r.memberId), bill=b.bills.find((x:any)=>x.id===r.billId)
  const amount=renewal?r.total:r.amount,desk=r.method==='Desk'
  const balance=renewal?(desk?r.total:0):due(b,bill)-r.amount
  const posted=!desk&&r.reference&&b.payments.some((x:any)=>x.kind==='payment'&&x.method==='UPI'&&x.reference?.toLowerCase()===r.reference.toLowerCase())
  const conflicting=!desk&&r.reference&&[...b.claims,...b.renewals].some((x:any)=>x.id!==r.id&&x.status==='pending'&&x.reference?.toLowerCase()===r.reference.toLowerCase())
  const invalid=posted||balance<0||(!renewal&&!bill)
  const prior=renewal&&b.terms.filter((x:any)=>x.memberId===r.memberId&&x.type===r.plan.type&&!x.cancelled).sort((a:any,z:any)=>z.end.localeCompare(a.end))[0]
  const start=prior&&prior.end>=today?todayPlus(prior.end,1):today
  async function submit(e:any) {
    e.preventDefault()
    const result=await run(renewal?'renew.review':'claim.review',{id:r.id,confirm:!reject,checked,reason},reject?'Request declined':renewal?'Renewal approved':'Payment confirmed')
    if(result){onClose();if(result.paymentId)openReceipt(result.paymentId)}
  }
  return <Drawer title={renewal?'Review renewal':'Verify UPI payment'} onClose={onClose} footer={<div className="actions">
    <button type="button" className="btn" onClick={()=>{setReject(!reject);check(false)}}>{reject?'Back':desk?'Decline':'Not received'}</button>
    <button className={'btn '+(reject?'danger':'primary')} type="submit" form="pay-review" disabled={busy||(reject?!reason.trim():!checked||invalid)}>{reject?'Confirm rejection':desk?'Approve renewal':'Confirm received'}</button>
  </div>}>
    <form className="stack" id="pay-review" onSubmit={submit}>
      <div className="row"><Avatar name={m?.name||'Member'} photo={m?.photo} size={44}/><div><h3>{m?.name||'Member'}</h3><small>{m?.number} · {m?.mobile}</small></div><Badge tone="warn">Pending</Badge></div>
      <section className="pay-quote">
        <small>{desk?'Payment at desk':'Claimed UPI payment'}</small><h2>{money(amount)}</h2>
        <Detail label="Plan">{renewal?r.plan.name:bill?.title}</Detail>
        {renewal&&<Detail label="New dates">{fmt(start)} – {fmt(todayPlus(start,r.plan.days-1))}</Detail>}
        {!!r.discount&&<Detail label="Quoted discount">{money(r.discount)}</Detail>}
        {!desk&&<><Detail label="Payee">{r.payee?.name}</Detail><Detail label="UPI ID">{r.payee?.handle}</Detail><Detail label="Bank reference">{r.reference||'Not supplied'}</Detail></>}
        <Detail label="Submitted">{rowTime(r)}</Detail>
        {!renewal&&<Detail label="Current balance">{money(due(b,bill))}</Detail>}
        {!invalid&&<Detail label={desk?'Due after approval':'Due after confirmation'} emphasis>{money(balance)}</Detail>}
      </section>
      {invalid&&<p role="alert" className="alert bad">{posted?'This bank reference is already on a receipt.':'The current bill no longer covers this amount.'} Resolve the discrepancy before accepting another payment.</p>}
      {conflicting&&<p className="alert bad">Another pending request uses this reference. Check which account the transfer belongs to.</p>}
      {reject?<><p className="muted">No payment or receipt will be posted. The member can correct the request and submit again.</p><Field label="Reason for rejection"><textarea autoFocus value={reason} required maxLength={300} onChange={e=>write(e.target.value)}/></Field></>:<>
        <div className="alert row"><ShieldCheck size={19}/><div className="pay-guidance">{desk?'Approval creates the membership and an unpaid bill. Collect at the desk separately.':'Check the receiving bank account. A screenshot or a typed reference is not proof of payment.'}</div></div>
        <label className="pay-check"><input checked={checked} disabled={!!invalid} type="checkbox" onChange={e=>check(e.target.checked)} required/>{desk?'I verified the plan, dates and amount due.':'I matched the payee, amount, time and transfer in the bank account.'}</label>
      </>}
    </form>
  </Drawer>
}

export function Review() {
  const {b,user,go,today}=useApp()
  const [selected,select]=useState<any>(), [history,show]=useState(false)
  const requests=[...b.claims,...b.renewals].sort(order)
  const pending=requests.filter((r:any)=>r.status==='pending')
  const joins=b.requests.filter((r:any)=>r.status==='pending'&&r.claim?.status==='pending')
  const recent=[...b.payments].reverse().sort(order)
  const view=history?requests.filter((r:any)=>r.status!=='pending'):pending
  if(!can(user,'confirm'))return <Empty title="Owner or authorized manager access required"/>
  return <div className="pay-workspace stack">
    <PageTitle title="Payment review" subtitle="Confirm direct UPI transfers and member renewal requests.">{can(user,'billing')&&<button className="btn" onClick={()=>go('payments')}><ReceiptText/>All payments</button>}</PageTitle>
    {joins.length>0&&<div className="alert between"><span>{joins.length} online join {joins.length===1?'payment needs':'payments need'} review.</span><button className="link" onClick={()=>go('requests')}>Open join requests</button></div>}
    <div className="pay-review-grid">
      <section className="card"><div className="tabs pay-tabs"><button className={!history?'active':''} onClick={()=>show(false)}>Awaiting review · {pending.length}</button><button className={history?'active':''} onClick={()=>show(true)}>Reviewed</button></div>
        {!view.length&&<Empty title={history?'No decisions yet':'No pending requests'} text={history?'Decisions will appear here.':'Member payment claims and renewals will appear here.'}/>}
        {view.map((r:any)=>{
          const m=b.members.find((x:any)=>x.id===r.memberId)
          return <div key={r.id} className="pay-review-row">
            <div className="row"><Avatar name={m?.name||'Member'} photo={m?.photo}/><div><b>{m?.name||'Member'}</b><small>{m?.number} · {rowTime(r)}</small></div></div>
            <div><strong>{money(r.amount??r.total)}</strong><small>{r.plan?'Renewal · '+r.method:'UPI'}{r.reference?' · '+r.reference:''}</small></div>
            {!history?<button className="btn small" aria-label={'Review '+(m?.name||'member')+' · '+money(r.amount??r.total)} onClick={()=>select(r)}>Review</button>:<Badge tone={r.status==='confirmed'?'good':'bad'}>{r.status==='confirmed'?<><CircleCheck size={14}/>Confirmed</>:<><CircleX size={14}/>Declined</>}</Badge>}
            {history&&r.reason&&<small className="full">{r.reason}</small>}
          </div>
        })}
      </section>
      {can(user,'billing')&&<section className="card pad stack"><div><small>Confirmed today · {fmt(today)}</small><h2 className="pay-headline">{money(sum(recent.filter(r=>r.date===today)))}</h2></div><hr className="divider"/><h3>Recent receipts</h3><HistoryRows rows={recent.slice(0,5)} embedded/></section>}
    </div>
    {selected&&<ReviewSheet item={selected} onClose={()=>select(undefined)}/>}
  </div>
}
