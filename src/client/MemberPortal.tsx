import { useEffect, useId, useState } from 'react'
import { Bell, CalendarDays, ChartNoAxesCombined, ChevronLeft, ChevronRight, CircleCheck, Clock, Dumbbell, House, LogOut, MessageCircle, Phone, QrCode, ReceiptText, ShieldCheck, Star } from 'lucide-react'
import { Avatar, Badge, CopyButton, Drawer, Empty, Field, QR, current, diff, due, fmt, frozen, link, money, rupees, time12, todayPlus, useApp } from './ui'
import { Training } from './Training'
import './member-portal.css'

type Row = Record<string, any>
const navigation = [
  { key: 'home', label: 'Home', Icon: House },
  { key: 'workout', label: 'Workout', Icon: Dumbbell },
  { key: 'classes', label: 'Classes', Icon: CalendarDays },
  { key: 'progress', label: 'Progress', Icon: ChartNoAxesCombined },
]
// The desk clock has minute precision; the newest event wins ties.
const latest = (rows: Row[]) => [...rows].reverse().sort((a, b) => (b.date + b.time).localeCompare(a.date + a.time))
const canPay = (b: Row) => !!(b.upi?.enabled && b.upi.handle && b.upi.name)
const safeLink = (value?: string) => !!value && /^https:\/\//i.test(value)
const phoneLink = (b: Row) => 'tel:' + (b.phone?.startsWith('+') ? '' : b.dial || '+91') + String(b.phone || '').replace(/[^\d+]/g, '')
function Contact() {
  const { b } = useApp()
  return <div className="row">
    {b.phone && <a className="btn" href={phoneLink(b)}><Phone />Call the desk</a>}
    {safeLink(b.whatsapp) && <a className="btn" href={b.whatsapp} target="_blank" rel="noopener noreferrer"><MessageCircle />WhatsApp</a>}
  </div>
}

function PaymentDetails({ amount }: { amount: number }) {
  const { b, demo } = useApp()
  const upi = 'upi://pay?' + new URLSearchParams({ pa: b.upi.handle, pn: b.upi.name, am: (amount / 100).toFixed(2), cu: 'INR' }).toString().replaceAll('+', '%20')
  const valid = Number.isSafeInteger(amount) && amount > 0
  return <div className="stack">
    <div className="mp-inset stack">
      <div className="between"><div><small>Pay directly to</small><strong>{b.upi.name}</strong></div><b className="mp-value">{money(amount)}</b></div>
      <div className="between"><span>{b.upi.handle}</span><CopyButton value={b.upi.handle} label="Copy UPI ID" /></div>
    </div>
    {demo ? <div className="alert">Demo only. No money moves. Use “I have paid” to test bank verification without opening a payment app.</div> :
      valid ? <>
        <a className="btn primary" href={upi}>Open UPI app</a>
        <details className="mp-details"><summary><QrCode size={18} />Show payment QR</summary>
          <div className="mp-qr"><QR value={upi} size={210} /><p>Scan from a second device to pay {money(amount)}. Not an entry code.</p></div>
        </details>
      </> : <p className="muted">Enter a valid positive amount within your balance.</p>}
    <Field label="UPI reference / UTR (optional)"><input name="reference" autoComplete="off" maxLength={100} placeholder="From your bank or payment app" /></Field>
    <div className="mp-help"><ShieldCheck size={20} /><span>The gym checks its bank before confirming. Never enter your banking PIN here.</span></div>
  </div>
}

function Payment({ billId, close }: { billId: string, close: () => void }) {
  const { b, run, busy } = useApp()
  const bill = b.bills.find((x: Row) => x.id === billId)
  const remaining = due(b, bill), formId = useId()
  const [value, set] = useState(String(remaining / 100))
  const amount = /^\d+(?:\.\d{1,2})?$/.test(value) ? rupees(value) : 0
  const pending = b.claims.some((r: Row) => r.billId === billId && r.status === 'pending')
  const available = canPay(b) && remaining > 0 && !pending
  return <Drawer title="Pay your balance" onClose={close} footer={<>
    <button className="btn" onClick={close} disabled={busy}>Cancel</button>
    {available && <button className="btn primary" form={formId} disabled={busy || amount <= 0 || amount > remaining}>I have paid</button>}
  </>}>
    {available ? <form id={formId} className="stack" onSubmit={async e => {
      e.preventDefault()
      const reference = new FormData(e.currentTarget).get('reference')
      if (await run('portal.claim', { amount, billId, reference }, 'Payment submitted for verification')) close()
    }}>
      <div className="between"><b>{bill.title}</b><span className="muted">{money(remaining)} due</span></div>
      <Field label="Amount (₹)"><input type="number" inputMode="decimal" min="0.01" step="0.01" max={remaining / 100} required value={value} onChange={e => set(e.target.value)} /></Field>
      <PaymentDetails amount={amount <= remaining ? amount : 0} />
      <p className="muted">Prefer cash or card? You can settle this bill at reception.</p>
    </form> : <div className="stack">
      <p>{pending ? 'Awaiting verification. You don’t need to pay again.' : remaining <= 0 ? 'This balance is settled.' : 'UPI is not set up. Please pay at the desk.'}</p>
      <Contact />
    </div>}
  </Drawer>
}

function Renew({ close }: { close: () => void }) {
  const { b, today, run, busy } = useApp()
  const m = b.members[0], formId = useId()
  const pending = b.renewals.filter((r: Row) => r.status === 'pending')
  const plans = b.plans.filter((p: Row) => p.status === 'active' && p.renew && (p.type !== 'PT' || m.trainerId) && !pending.some((r: Row) => r.plan.type === p.type))
  const [key, choose] = useState('')
  const [method, setMethod] = useState('Desk')
  const plan = plans.find((p: Row) => p.id === key)
  const quote = (p: Row) => {
    const prev = b.terms.filter((t: Row) => t.type === p.type && !t.cancelled).sort((a: Row, b: Row) => b.end.localeCompare(a.end))[0]
    const start = prev?.end >= today ? todayPlus(prev.end, 1) : today
    const discount = p.discount || 0
    const subtotal = p.fee - discount
    const tax = Math.round(subtotal * b.tax / 100)
    return { start, end: todayPlus(start, p.days - 1), discount, tax, total: subtotal + tax }
  }
  const summary = plan && quote(plan)
  return <Drawer title="Renew membership" onClose={close} footer={<>
    <button className="btn" onClick={close} disabled={busy}>Cancel</button>
    {plan && <button form={formId} className="btn primary" disabled={busy || (method === 'UPI' && (!canPay(b) || !summary.total))}>{method === 'UPI' ? 'I have paid' : 'Request renewal'}</button>}
  </>}>
    <form className="stack" id={formId} onSubmit={async e => {
      e.preventDefault()
      if (!plan) return
      const reference = new FormData(e.currentTarget).get('reference') || ''
      if (await run('portal.renew', { planId: plan.id, method, total: summary.total, reference }, 'Renewal sent to the desk for approval')) close()
    }}>
      {pending.map((r: Row) => <div key={r.id} className="alert">{r.plan.name}: awaiting approval. Your current plan hasn’t changed.</div>)}
      {!plans.length && <><Empty title="No other plans available" text="Ask reception about your renewal options." /><Contact /></>}
      {plans.map((p: Row) => {
        const q = quote(p)
        return <label key={p.id} className={'mp-plan-choice ' + (key === p.id ? 'selected' : '')}>
          <input name="planId" value={p.id} type="radio" checked={key === p.id} onChange={() => { choose(p.id); setMethod('Desk') }} />
          <div><b>{p.name}</b><small>{p.days} days{p.type === 'PT' ? ' · ' + p.sessions + ' sessions' : ''}</small><small>{fmt(q.start)} – {fmt(q.end)}</small></div>
          <div className="right"><b>{money(q.total)}</b>{q.discount > 0 && <small>Save {money(q.discount)}</small>}</div>
        </label>
      })}
      {plan && <>
        <div className="mp-inset stack">
          <div className="between"><span>Plan fee</span><span>{money(plan.fee)}</span></div>
          {summary.discount > 0 && <div className="between"><span>Renewal discount</span><span>−{money(summary.discount)}</span></div>}
          {!!summary.tax && <div className="between"><span>Tax</span><span>{money(summary.tax)}</span></div>}
          <div className="between"><b>Total</b><b>{money(summary.total)}</b></div>
        </div>
        <Field label="How would you like to pay?"><select value={method} onChange={e => setMethod(e.target.value)}>
          <option value="Desk">Pay at the desk</option><option value="UPI" disabled={!canPay(b) || !summary.total}>UPI{!canPay(b) ? ' · unavailable' : ''}</option>
        </select></Field>
        {method === 'UPI' && canPay(b) && <PaymentDetails amount={summary.total} />}
        <p className="muted">Dates are an estimate based on today’s membership. Your gym approves the request before adding a new plan.</p>
      </>}
    </form>
  </Drawer>
}

function Calendar({ visits, history }: { visits: Row[], history: () => void }) {
  const { today } = useApp()
  const [month, change] = useState(today.slice(0, 7) + '-01')
  const first = new Date(month + 'T00:00:00Z')
  const prev = todayPlus(month, -1).slice(0, 7) + '-01'
  const next = todayPlus(month, 32).slice(0, 7) + '-01'
  const visible = visits.filter(v => v.date >= month && v.date < next)
  const dates = new Set(visible.map(v => v.date))
  const leading = (first.getUTCDay() + 6) % 7
  const label = first.toLocaleDateString('en-IN', { month: 'long', year: 'numeric', timeZone: 'UTC' })
  return <section className="card pad stack">
    <div className="between"><h2>Attendance</h2><button className="link" onClick={history}>View history</button></div>
    <div className="mp-month">
      <button className="icon-btn" aria-label="Previous month" onClick={() => change(prev)}><ChevronLeft /></button>
      <b>{label}</b>
      <button className="icon-btn" aria-label="Next month" disabled={next > today} onClick={() => change(next)}><ChevronRight /></button>
    </div>
    <div className="mp-calendar" aria-label={'Visits in ' + label}>
      {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((day, i) => <small key={i}>{day}</small>)}
      {Array.from({ length: leading }, (_, i) => <span key={'gap' + i} />)}
      {Array.from({ length: diff(next, month) }, (_, i) => {
        const iso = todayPlus(month, i)
        const present = dates.has(iso)
        return <div key={iso} className={(iso === today ? 'today ' : '') + (present ? 'visited' : '')}>
          <span>{i + 1}{present && <span className="sr-only"> · visited</span>}</span>
        </div>
      })}
    </div>
    <div className="between"><span className="mp-help"><i className="mp-key" />{dates.size} days visited</span><strong>{visible.length} {visible.length === 1 ? 'visit' : 'visits'}</strong></div>
  </section>
}

function Reminders({ member }: { member: Row }) {
  const { b, run, busy, today } = useApp()
  const supported = typeof Notification !== 'undefined' && window.isSecureContext
  const [permission, set] = useState(supported ? Notification.permission : 'denied')
  const jobs = b.jobs || []
  const dueToday = jobs.filter((j: Row) => j.date === today)
  useEffect(() => {
    if (!member.reminders || !supported || permission !== 'granted') return
    for (const job of dueToday) {
      const suffix = job.id + ':' + today
      const key = 'gymsync-notice:' + suffix
      try {
        // Don't send today's reminder again after a branding update.
        if (localStorage.getItem(key) || localStorage.getItem('setlane-notice:' + suffix)) continue
        new Notification(b.name, { body: 'Your membership has a renewal reminder. Open your portal for details.', tag: key })
        localStorage.setItem(key, '1')
      } catch { set('denied') }
    }
  }, [member.reminders, supported, permission, today, b.name, jobs])
  return <div className="stack">
    <label className="mp-reminders"><Bell size={18} /><span>Renewal reminders</span>
      <input type="checkbox" role="switch" checked={!!member.reminders} disabled={busy} onChange={async e => {
        const enabled = e.target.checked
        if (enabled && supported && Notification.permission === 'default') {
          try { set(await Notification.requestPermission()) } catch { set('denied') }
        }
        await run('portal.reminders', { enabled }, enabled ? 'Reminders turned on' : 'Reminders turned off')
      }} />
    </label>
    {member.reminders && <small>{permission === 'granted' ? 'Device alerts work while this portal is open. Background delivery isn’t connected.' : 'Device notifications are unavailable or blocked. Look here for reminders before expiry and on your last day.'}</small>}
    {member.reminders && dueToday.map((job: Row) => {
      const term = b.terms.find((t: Row) => t.id === job.termId)
      return term && <div className="alert" key={job.id}>{term.name} {term.end === today ? 'ends today' : 'ends on ' + fmt(term.end)}.</div>
    })}
  </div>
}

function Feedback({ close }: { close: () => void }) {
  const { b, run, busy } = useApp()
  const [rating, set] = useState(0)
  const formId = useId()
  return <Drawer title="Private feedback" onClose={close} footer={<button className="btn primary" form={formId} disabled={!rating || busy}>Send feedback</button>}>
    <form id={formId} className="stack" onSubmit={async e => {
      e.preventDefault()
      const note = new FormData(e.currentTarget).get('note')
      if (await run('portal.feedback', { rating, note }, 'Thank you. Your feedback is private.')) close()
    }}>
      <p>How was your experience at {b.name}?</p>
      <div className="mp-stars">{[1, 2, 3, 4, 5].map(i => <button key={i} type="button" aria-label={i + (i === 1 ? ' star' : ' stars')} aria-pressed={rating === i} onClick={() => set(i)}><Star fill={i <= rating ? 'currentColor' : 'none'} /></button>)}</div>
      <Field label="Your comments (optional)"><textarea name="note" maxLength={700} /></Field>
      {safeLink(b.review) && <a href={b.review} target="_blank" rel="noopener noreferrer">Leave a public Google review</a>}
    </form>
  </Drawer>
}

function Home({ show }: { show: (key: string) => void }) {
  const { b, user, today, go, openReceipt, qr } = useApp()
  const m = b.members.find((x: Row) => x.id === user.memberId)
  if (!m) return <Empty title="Member not found" text="Please contact reception." />
  const gym = current(b, m, today)
  const pt = current(b, m, today, 'PT')
  const term = gym || pt
  const upcoming = b.terms.filter((t: Row) => t.start > today && !t.cancelled).sort((a: Row, b: Row) => a.start.localeCompare(b.start))
  const remaining = term ? diff(term.end, today) : 0
  const isFrozen = frozen(term, today)
  const visits = b.visits.filter((v: Row) => !v.void)
  const dues = b.bills.filter((bill: Row) => due(b, bill) > 0)
  const total = dues.reduce((n: number, bill: Row) => n + due(b, bill), 0)
  const payments = latest(b.payments).filter(p => p.amount > 0)
  const pendingRenewal = b.renewals.filter((r: Row) => r.status === 'pending')
  const rejected = [...b.renewals].reverse().find((r: Row) => r.status === 'rejected')
  const trainer = b.staff.find((s: Row) => s.id === m.trainerId)
  const training = b.appointments.filter((s: Row) => s.status === 'scheduled' && s.day >= today).sort((a: Row, b: Row) => (a.day + a.time).localeCompare(b.day + b.time))[0]
  return <>
    <div className="mp-welcome">
      <Avatar name={m.name} photo={m.photo} size={50} />
      <div><h1>{m.name}</h1><span className="muted">{m.number} · {visits.length} {visits.length === 1 ? 'visit' : 'visits'} since {fmt(m.joined)}</span></div>
      {m.card && <button className="icon-btn" aria-label="Show member QR card" onClick={() => show('card')}><QrCode /></button>}
    </div>
    {['counter', 'gate'].includes(qr) && <Training page="gate" />}
    {b.notices.length > 0 && <details className="card pad mp-details" open>
      <summary><Bell size={18} />Updates from {b.name}</summary>
      {latest(b.notices).slice(0, 5).map(n => <div key={n.id} className="mp-record"><small>{fmt(n.date)} · {time12(n.time)}</small><p>{n.message}</p></div>)}
    </details>}
    <div className="mp-columns">
      <div className="stack">
        <section className="card mp-plan">
          <div className="mp-plan-top stack">
            <div className="between"><span className="mp-kicker">My membership</span>
              <Badge tone={m.left || !term ? 'neutral' : isFrozen ? 'warn' : 'good'}>{m.left ? 'Left' : !term ? upcoming.length ? 'Upcoming' : 'No active plan' : isFrozen ? 'Frozen' : 'Active'}</Badge>
            </div>
            {term && !m.left ? <>
              <div className="between"><h2>{term.name}</h2><b>{remaining === 0 ? 'Ends today' : remaining + (remaining === 1 ? ' day left' : ' days left')}</b></div>
              <div className="mp-duration"><i style={{ width: Math.max(2, Math.min(100, 100 * (remaining + 1) / (diff(term.end, term.start) + 1))) + '%' }} /></div>
              <div className="between"><span>{fmt(term.start)}</span><span>{fmt(term.end)}</span></div>
              {isFrozen && <span>Frozen through {fmt(term.frozenUntil)}</span>}
            </> : <p>{m.left ? 'Talk to reception to reactivate your account.' : upcoming.length ? upcoming[0].name + ' starts ' + fmt(upcoming[0].start) : b.terms.length ? 'Choose another plan to get back to training.' : 'Ask reception to set up your first plan.'}</p>}
            <div className="between">
              <button className="link" onClick={() => show('plans')}>Plan history</button>
              {!m.left && b.terms.length > 0 && <button className="btn" onClick={() => show('renew')}>Renew plan</button>}
            </div>
          </div>
          <div className="pad"><Reminders member={m} /></div>
        </section>
        {term && upcoming.map((x: Row) => <div className="alert" key={x.id}>{x.name} starts {fmt(x.start)} · through {fmt(x.end)}</div>)}
        {pendingRenewal.map((r: Row) => <div key={r.id} className="card pad stack">
          <div className="between"><b>{r.plan.name}</b><Badge tone="warn">{r.method === 'UPI' ? 'Awaiting verification' : 'Awaiting approval'}</Badge></div>
          <p>{money(r.total)} · {r.method === 'UPI' ? 'UPI reported. Don’t pay again.' : 'Pay at the desk.'}</p>
        </div>)}
        {rejected && rejected.id === b.renewals.at(-1)?.id && <p className="alert bad">Renewal not approved: {rejected.reason}</p>}
        <section className="card pad stack">
          <div className="between"><h2>Balance due</h2><b className="mp-value">{money(total)}</b></div>
          {dues.map((bill: Row) => {
            const claim = [...b.claims].reverse().find((r: Row) => r.billId === bill.id)
            return <div className="mp-record stack" key={bill.id}>
              <div className="between"><div><strong>{bill.title}</strong><small>{fmt(bill.date)}</small></div><b>{money(due(b, bill))}</b></div>
              {claim?.status === 'pending' ? <>
                <div className="between"><Badge tone="warn">Awaiting verification</Badge><span>{money(claim.amount)} · UPI</span></div>
                <small>Your balance changes after the desk confirms the transfer. Don’t pay again.</small>
              </> : <>
                {claim?.status === 'rejected' && <p className="alert bad">Not received: {claim.reason}. Check the transfer with reception before paying again.</p>}
                <button className="btn primary" onClick={() => show('pay:' + bill.id)}>{!canPay(b) ? 'Pay at the desk' : claim?.status === 'rejected' ? 'Correct payment details' : 'Pay with UPI'}</button>
              </>}
            </div>
          })}
          {!total && <div className="mp-help positive"><CircleCheck size={18} />No outstanding balance</div>}
          {payments.length > 0 && <div className="between mp-record">
            <div><small>Latest payment · {fmt(payments[0].date)}</small><b>{money(payments[0].amount)} · {payments[0].method}</b></div>
            <button className="link" onClick={() => openReceipt(payments[0].id)}><ReceiptText />View receipt{payments[0].receipt ? ' · ' + payments[0].receipt : ''}</button>
          </div>}
          <button className="link" onClick={() => show('payments')}>All payments & receipts</button>
        </section>
      </div>
      <div className="stack">
        <Calendar visits={visits} history={() => show('visits')} />
        {(trainer || pt) && <section className="card pad stack">
          <div className="between"><h2>Personal training</h2>{pt && <Badge tone="good">{pt.sessions - (pt.used || 0)} / {pt.sessions} left</Badge>}</div>
          {trainer && <p>Trainer · <b>{trainer.name}</b></p>}
          {training && <div className="mp-help"><Clock size={18} />Next · {fmt(training.day)} at {time12(training.time)}</div>}
          <button className="btn" onClick={() => go('workout')}><Dumbbell />My workout & diet</button>
        </section>}
        <section className="card pad stack">
          <div className="between"><h2>{b.name}</h2><button className="link" onClick={() => show('hours')}>Opening hours</button></div>
          {(b.address || b.city) && <p className="muted">{[b.address, b.city].filter(Boolean).join(', ')}</p>}
          <Contact />
          <div className="between"><button className="link" onClick={() => go('fitness')}>Fitness Corner</button><button className="link" onClick={() => show('feedback')}>Private feedback</button></div>
          <div className="row">{[['instagram','Instagram'], ['facebook','Facebook'], ['youtube','YouTube'], ['group','WhatsApp group'], ['review','Google review']].filter(([key]) => safeLink(b[key])).map(([key, label]) => <a key={key} href={b[key]} rel="noopener noreferrer" target="_blank">{label}</a>)}</div>
        </section>
      </div>
    </div>
  </>
}

function RecordSheet({ section, close }: { section: string, close: () => void }) {
  const { b, user, openReceipt } = useApp()
  const m = b.members.find((x: Row) => x.id === user.memberId)
  if (section.startsWith('pay:')) return <Payment billId={section.slice(4)} close={close} />
  if (section === 'renew') return <Renew close={close} />
  if (section === 'feedback') return <Feedback close={close} />
  const titles: Record<string, string> = { card: 'Member card', visits: 'Visit history', payments: 'Payments & receipts', plans: 'Plan history', hours: 'Opening hours' }
  return <Drawer title={titles[section]} onClose={close}>
    {section === 'card' && m?.card && <div className="mp-qr stack">
      <Avatar name={b.name} photo={b.logo} size={52} /><h2>{b.name}</h2>
      <QR value={link(m.card)} size={230} /><div><b>{m.name}</b><small>{m.number}</small></div>
      <p>Show this code at reception to check in.</p>
    </div>}
    {section === 'visits' && <Training page="attendance" memberId={user.memberId} />}
    {section === 'hours' && <div className="stack">
      {['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'].map((d, i) => <div className="between" key={d}><b>{d}</b><span>{b.hours[i]}</span></div>)}
      {b.holidays && <p className="mp-inset">{b.holidays}</p>}<small>{b.timezone}</small>
    </div>}
    {section === 'plans' && (!b.terms.length ? <Empty title="No plans yet" text="Ask the desk to assign a plan." /> :
      [...b.terms].sort((a, b) => b.start.localeCompare(a.start)).map(t => <div className="mp-record stack" key={t.id}>
        <div className="between"><b>{t.name}</b><Badge>{t.type}</Badge></div><span>{fmt(t.start)} – {fmt(t.end)}</span>
        {t.cancelled && <small>Cancelled from {fmt(t.cancelled)}</small>}
        {t.freezes?.map((f: Row, i: number) => <small key={i}>Freeze · {fmt(f.from)} – {fmt(f.until)}</small>)}
      </div>))}
    {section === 'payments' && (!b.payments.length ? <Empty title="No payments yet" text="Confirmed payments will appear here." /> :
      latest(b.payments).map(p => <div className="mp-record stack" key={p.id}>
        <div className="between"><b>{b.bills.find((x: Row) => x.id === p.billId)?.title || 'Payment'}</b><b>{money(p.amount)}</b></div>
        <small>{fmt(p.date)} · {time12(p.time)} · {p.method}{p.kind !== 'payment' ? ' · ' + p.kind : ''}</small>
        <div className="between"><span>{p.receipt || p.legacy || 'Imported payment'}</span>
          <button className="link" onClick={() => { close(); openReceipt(p.id) }}>View receipt</button></div>
      </div>))}
  </Drawer>
}

export function Portal({ page }: { page: string }) {
  const { b, go, demo, today, logout, busy, qr } = useApp()
  const [sheet, show] = useState('')
  const route = ['workout', 'classes', 'progress', 'fitness'].includes(page) ? page : 'home'
  const hours = b.hours[new Date(today + 'T00:00:00Z').getUTCDay()]
  return <div className="mp-shell">
    <header className="mp-header no-print"><div>
      <button className="mp-identity" onClick={() => show('hours')} aria-label="Gym opening hours">
        <Avatar name={b.name} photo={b.logo} size={40} />
        <span><b>{b.name}</b><small>Today · {hours}</small></span>
      </button>
      {demo && <Badge tone="info">Demo</Badge>}
      <button className="icon-btn" title="Sign out" aria-label="Sign out" disabled={busy} onClick={() => logout(qr ? 'memberLogin' : 'login')}><LogOut /></button>
    </div></header>
    <nav className="mp-nav no-print" aria-label="Member navigation">{navigation.map(({ key, label, Icon }) =>
      <button key={key} aria-current={route === key ? 'page' : undefined} onClick={() => go(key)}><Icon />{label}</button>)}</nav>
    <main className="stack mp-main" key={route}>
      {route === 'home' ? <Home show={show} /> : <Training page={route} />}
    </main>
    {sheet && <RecordSheet key={sheet} section={sheet} close={() => show('')} />}
  </div>
}
