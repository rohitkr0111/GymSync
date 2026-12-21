import { useId, useRef, useState } from 'react'
import { ArrowDown, ArrowUp, Check, ChevronLeft, ChevronRight, CircleCheck, Clock3, Copy, Dumbbell, HeartPulse, Plus, ScanLine, Settings2, Trash2, UserRoundPlus, Utensils } from 'lucide-react'
import { useApp, fmt, todayPlus, Drawer, Field, Empty, Badge, Avatar, PageTitle, can } from './ui'
import './training.css'

type Data = Record<string, any>
type Props = { page: string, memberId?: string, id?: string }
const memberOf = (b: Data, key: string) => b.members.find((m: Data) => m.id === key)
const trainers = (b: Data) => (b.staff || []).filter((s: Data) => s.role === 'trainer' && s.active !== false)
const dateOrder = (a: Data, b: Data) => (a.day + a.time).localeCompare(b.day + b.time)
const forClient = (rows: Data[], key: string) => (rows || []).filter(x => x.memberId === key)
const filled = (r: Data) => r.title?.trim() && r.lines?.trim()
const localTime = (value: string) => value ? ((Number(value.slice(0, 2)) + 11) % 12 + 1) + value.slice(2, 5) + (Number(value.slice(0, 2)) >= 12 ? ' pm' : ' am') : '—'
const weekday = (iso: string, format: 'short' | 'long' = 'short') => new Date(iso + 'T12:00:00').toLocaleDateString('en-IN', { weekday: format })
const classFinished = (c: Data, day: string, time: string) => c.day < day || (c.day === day && +c.time.slice(0, 2) * 60 + +c.time.slice(3) + c.minutes <= +time.slice(0, 2) * 60 + +time.slice(3))

function Dialog({ title, close, action, children, values = {}, submit = 'Save', success, after, danger = false, wide = false }: any) {
  const { run, busy } = useApp()
  const form = useId()
  return <Drawer title={title} onClose={close} wide={wide} footer={<div className="row">
    <button className="btn" onClick={close} disabled={busy}>Cancel</button>
    <button form={form} type="submit" disabled={busy} className={'btn ' + (danger ? 'danger' : 'primary')}>{busy ? 'Saving…' : submit}</button>
  </div>}>
    <form id={form} className="stack tr-form" onSubmit={async event => {
      event.preventDefault()
      const fields = Object.fromEntries(new FormData(event.currentTarget))
      const payload = typeof values === 'function' ? values(fields) : { ...fields, ...values }
      const result = await run('training.' + action, payload, success || 'Changes saved')
      if (result) { close(); after?.(result, fields) }
    }}>{children}</form>
  </Drawer>
}

function Reason({ label = 'Reason' }: { label?: string }) {
  return <Field label={label}><textarea name="reason" maxLength={300} required rows={3} placeholder="Recorded in the audit history" /></Field>
}

function MemberPicker({ initial = '', exclude = [] }: { initial?: string, exclude?: string[] }) {
  const { b } = useApp()
  const [q, set] = useState('')
  const rows = b.members.filter((m: Data) => !m.left && !exclude.includes(m.id) && [m.name, m.number, m.mobile].join(' ').toLowerCase().includes(q.toLowerCase()))
  return <div className="stack">
    <Field label="Find member"><input type="search" placeholder="Name, mobile or member number" value={q} onChange={e => set(e.target.value)} /></Field>
    <Field label={'Member · ' + rows.length + ' found'}><select name="memberId" required defaultValue={initial} key={q}>
      <option value="">Choose a member</option>
      {rows.map((m: Data) => <option key={m.id} value={m.id}>{m.name} · {m.number}</option>)}
    </select></Field>
  </div>
}

function CoachOptions({ initial = '', unassign = false }: { initial?: string, unassign?: boolean }) {
  const { b } = useApp()
  const rows = trainers(b)
  return <Field label="Trainer"><select name={unassign ? 'trainerId' : 'coachId'} required defaultValue={initial || (unassign ? '' : rows[0]?.id)}>
    <option value="">Choose a trainer</option>
    {unassign && <option value="none">Unassign trainer</option>}
    {rows.map((s: Data) => <option key={s.id} value={s.id}>{s.name}</option>)}
  </select>{!rows.length && <small className="muted">Add an active trainer in Staff first.</small>}</Field>
}

function DateStepper({ day, set, step = 1 }: any) {
  const { today } = useApp()
  return <div className="tr-date">
    <button className="icon-btn" aria-label="Previous period" onClick={() => set(todayPlus(day, -step))}><ChevronLeft size={18} /></button>
    <input type="date" aria-label="Select date" value={day} onChange={e => e.target.value && set(e.target.value)} />
    <button className="icon-btn" aria-label="Next period" onClick={() => set(todayPlus(day, step))}><ChevronRight size={18} /></button>
    <button className="link" onClick={() => set(today)}>Today</button>
  </div>
}

function Gate() {
  const { b, busy, run } = useApp()
  const [result, set] = useState<Data>()
  if (b.settings?.selfCheckin === false) return <p className="muted">Self check-in is off. Please check in with reception.</p>
  return <div className="stack">
    {result && <div className="tr-confirm" role="status"><CircleCheck size={19} />{result.already ? 'Already checked in' : 'Checked in'} at {localTime(result.time)}</div>}
    <button className="btn primary" disabled={busy} onClick={async () => set(await run('training.checkin', {}))}><ScanLine size={19} />Check in at {b.name}</button>
  </div>
}

function PeakHours() {
  const { b, today } = useApp()
  const counts = Array(24).fill(0)
  for (const v of b.visits) if (!v.void && v.date <= today && v.date >= todayPlus(today, -29)) counts[+v.time.slice(0, 2)]++
  const peak = Math.max(...counts)
  const hour = (n: number) => localTime(String(n % 24).padStart(2, '0') + ':00')
  return <section className="card pad stack">
    <div className="between"><h3>Peak hours</h3><span className="muted">Last 30 days · {fmt(todayPlus(today, -29))} – {fmt(today)}</span></div>
    {!peak ? <Empty title="No visits in this period" text="Hourly totals will appear after the first check-in." /> : <>
      <div className="row"><Badge tone="good">Busiest</Badge><strong>{hour(counts.indexOf(peak))} – {hour(counts.indexOf(peak) + 1)}</strong><span className="muted">{peak} check-ins</span></div>
      <div className="tr-peak" aria-hidden="true">{counts.map((n, i) => <div key={i} title={hour(i) + ' · ' + n}>
        <i style={{ height: Math.max(2, n / peak * 85) + 'px' }} className={n === peak ? 'tr-highlight' : ''} />
        <small>{i % 4 === 0 ? hour(i).replace(':00', '') : ''}</small>
      </div>)}</div>
      <details><summary>Hourly totals</summary><div className="table-wrap"><table><thead><tr><th>Hour starting</th><th className="right">Visits</th></tr></thead>
        <tbody>{counts.map((n, i) => <tr key={i}><td>{hour(i)}</td><td className="right">{n}</td></tr>)}</tbody></table></div></details>
    </>}
  </section>
}

function Visits({ memberId }: { memberId?: string }) {
  const { b, user, today, time, busy, run, openMember } = useApp()
  const [day, setDay] = useState(today)
  const [modal, setModal] = useState<Data>()
  const [query, setQuery] = useState('')
  const [result, setResult] = useState<Data>()
  const input = useRef<HTMLInputElement>(null)
  const close = () => setModal(undefined)
  const edit = can(user, 'checkin.edit'), manage = can(user, 'settings.edit') && edit
  const rows = b.visits.filter((v: Data) => memberId ? v.memberId === memberId && !v.void : v.date === day)
    .sort((a: Data, b: Data) => (b.date + b.time).localeCompare(a.date + a.time))
  const count = new Set(rows.filter((v: Data) => !v.void).map((v: Data) => v.memberId)).size
  const matches = query.trim() ? b.members.filter((m: Data) => [m.name, m.mobile, m.number].join(' ').toLowerCase().includes(query.trim().toLowerCase())).slice(0, 6) : []
  function finish(r: Data) {
    setResult(r)
    if (r) { setQuery(''); setDay(today) }
    requestAnimationFrame(() => input.current?.focus())
  }
  async function check(payload: Data) {
    setResult(undefined)
    finish(await run('training.checkin', payload))
  }
  return <div className="stack tr-area">
    {!memberId && <>
      <PageTitle title="Check-in desk" subtitle={weekday(today, 'long') + ', ' + fmt(today) + ' · ' + b.name}>
        {manage && <><button className="btn" onClick={() => setModal({ op: 'entryRules' })}><Settings2 size={17} />Access rules</button>
          <button className="btn" onClick={() => setModal({ op: 'backfill' })}><Plus size={17} />Add past visit</button></>}
      </PageTitle>
      {edit && <section className="card pad stack">
        <form className="tr-search" onSubmit={e => { e.preventDefault(); check({ query }) }}>
          <label><ScanLine size={22} /><input aria-label="Member number, card or mobile" ref={input} autoComplete="off" autoFocus required placeholder="Member number, card or mobile" value={query} onChange={e => { setQuery(e.target.value); setResult(undefined) }} /></label>
          <button className="btn primary" disabled={busy}><Check size={18} />Check in</button>
        </form>
        {matches.length > 0 && <div className="tr-list">{matches.map((m: Data) => <div key={m.id} className="between">
          <button className="tr-person" disabled={busy} onClick={() => check({ memberId: m.id })}><Avatar name={m.name} photo={m.photo} /><span><b>{m.name}</b><small>{m.number} · {m.mobile}</small></span></button>
          {manage && <button className="link" onClick={() => setModal({ op: 'checkin', m })}>Override</button>}
        </div>)}</div>}
        {result ? <div role="status" className="tr-confirm"><CircleCheck size={22} /><div><strong>{result.already ? 'Already checked in' : 'Checked in'} · {localTime(result.time)}</strong><div>{result.name} · {result.number} · {result.plan}</div></div>
          {result.warning && <Badge tone="warn">{result.warning}</Badge>}</div> : <span className="muted">Scan a member card or enter a number and press Enter. Search by name to pick a match.</span>}
      </section>}
    </>}
    <section className="card">
      <div className="between pad"><div><h3>{memberId ? 'Attendance' : 'Daily register'}</h3>
        <span className="muted">{memberId ? rows.length + ' visits' + (rows.length ? ' · First visit ' + fmt(rows.at(-1).date) : '') : count + ' unique visitors · ' + rows.filter((r: Data) => !r.void && !r.out).length + ' inside'}</span></div>
        {!memberId && <DateStepper day={day} set={setDay} />}</div>
      {!rows.length ? <Empty title="No visits yet" text={memberId ? 'The first visit will appear here.' : 'No check-ins recorded for this day.'} /> :
        <div className="table-wrap"><table className="tr-mobile"><thead><tr><th>{memberId ? 'Date' : 'Member'}</th><th>In / out</th><th>Entry</th><th>Source</th>{edit && <th className="right">Actions</th>}</tr></thead>
          <tbody>{rows.map((v: Data) => {
            const m = memberOf(b, v.memberId)
            return <tr key={v.id}>
              <td>{memberId ? fmt(v.date) : <button className="tr-person" disabled={!can(user, 'members')} onClick={() => openMember(v.memberId)}><Avatar name={m?.name || 'Member'} photo={m?.photo} /><span><b>{m?.name || 'Former member'}</b><small>{m?.number}</small></span></button>}</td>
              <td>{localTime(v.time)} <span className="muted">/ {localTime(v.out)}</span>{v.outDate && v.outDate !== v.date && <small className="muted"> · {fmt(v.outDate)}</small>}</td>
              <td>{v.void ? <Badge tone="bad">Voided</Badge> : v.override ? <Badge tone="warn">Override</Badge> : v.plan || 'Gym plan'}</td>
              <td className="muted">{v.source}{v.actor && v.actor !== 'Self' ? ' · ' + v.actor : ''}</td>
              {edit && <td><div className="tr-actions">{!v.void && !v.out && <button className="btn small" disabled={busy} onClick={async () => { await run('training.checkout', { id: v.id }, 'Checked out'); input.current?.focus() }}>Check out</button>}
                {manage && !v.void && <><button className="link" onClick={() => setModal({ op: 'correctVisit', v })}>Correct</button>
                  <button className="link tr-danger" onClick={() => setModal({ op: 'voidVisit', v })}>Void</button></>}</div></td>}
            </tr>
          })}</tbody></table></div>}
    </section>
    {!memberId && <PeakHours />}
    {modal?.op === 'entryRules' && <Dialog title="Access rules" close={close} action={modal.op} values={(f: Data) => ({ selfCheckin: !!f.selfCheckin, holdDues: !!f.holdDues })}>
      <label className="row"><input type="checkbox" name="selfCheckin" defaultChecked={b.settings.selfCheckin !== false} />Allow gate and counter QR check-in</label>
      <label className="row"><input type="checkbox" name="holdDues" defaultChecked={b.settings.holdDues} />Hold entry for outstanding balances</label>
      <p className="muted">Without a hold, the desk sees a warning. Missing or frozen memberships still block entry.</p>
    </Dialog>}
    {modal?.op === 'checkin' && <Dialog title="Override entry" close={close} action={modal.op} values={{ memberId: modal.m.id }} after={finish} submit="Allow entry">
      <p>Allow <b>{modal.m.name}</b> to enter even if their membership is not valid or their balance is on hold.</p><Reason />
    </Dialog>}
    {['correctVisit', 'voidVisit', 'backfill'].includes(modal?.op) && <Dialog title={modal.op === 'backfill' ? 'Add past visit' : modal.op === 'voidVisit' ? 'Void this visit?' : 'Correct visit'} action={modal.op}
      values={{ id: modal.v?.id }} close={close} danger={modal.op === 'voidVisit'} submit={modal.op === 'voidVisit' ? 'Void visit' : 'Save visit'} after={(_: Data, f: Data) => f.date && setDay(f.date)}>
      {modal.v ? <p><strong>{memberOf(b, modal.v.memberId)?.name}</strong> · {fmt(modal.v.date)} · {localTime(modal.v.time)}</p> : <MemberPicker />}
      {modal.op !== 'voidVisit' && <><Field label="Date"><input name="date" required type="date" max={today} defaultValue={modal.v?.date || day} /></Field>
        <div className="form-grid"><Field label="Time in"><input type="time" name="time" required defaultValue={modal.v?.time || time} /></Field>
          <Field label="Time out"><input type="time" name="out" required={!modal.v} defaultValue={modal.v?.out} /></Field></div></>}
      <Reason />
    </Dialog>}
  </div>
}

function Classes() {
  const { b, user, today, time = '00:00', run, busy } = useApp()
  const self = user.role === 'member'
  const edit = can(user, 'classes.edit')
  const [day, setDay] = useState(today)
  const [week, setWeek] = useState(self)
  const [modal, set] = useState<Data>()
  const close = () => set(undefined)
  const start = self ? day : week ? todayPlus(day, -(new Date(day + 'T12:00:00').getDay() + 6) % 7) : day
  const end = todayPlus(start, week ? 6 : 0)
  const rows = b.classes.filter((c: Data) => c.day >= start && c.day <= end && (!self || (!c.cancelled && !classFinished(c, today, time)))).sort(dateOrder)
  const roster = (key: string) => b.reservations.filter((r: Data) => r.classId === key && r.status !== 'cancelled')
  const slot = b.classes.find((c: Data) => c.id === modal?.classId)
  return <div className="stack tr-area">
    <PageTitle title="Classes" subtitle={self ? 'Book a spot or join a waitlist.' : 'Manage the timetable, bookings and attendance.'}>
      {edit && <button className="btn primary" onClick={() => set({ op: 'scheduleClass' })}><Plus size={18} />Schedule class</button>}
    </PageTitle>
    <div className="between">
      {!self && <div className="tabs"><button className={!week ? 'active' : ''} onClick={() => setWeek(false)}>Day</button><button className={week ? 'active' : ''} onClick={() => setWeek(true)}>Week</button></div>}
      <DateStepper day={day} set={setDay} step={week ? 7 : 1} />
      {week && <span className="muted">{fmt(start)} – {fmt(end)}</span>}
    </div>
    {!rows.length && <div className="card"><Empty title="No classes scheduled" text="Try another day or week." /></div>}
    {Array.from(new Set<string>(rows.map((c: Data) => c.day))).map(iso => <section key={iso} className="card">
      <h3 className="tr-title">{weekday(iso, 'long')} · {fmt(iso)}</h3>
      {rows.filter((c: Data) => c.day === iso).map((c: Data) => {
        const booked = self ? roster(c.id).find((r: Data) => r.memberId === user.memberId) : null
        const finished = classFinished(c, today, time)
        return <div className="tr-class" key={c.id}>
          <div><strong>{localTime(c.time)}</strong><small>{c.minutes} min</small></div>
          <div><b>{c.name}</b><small>{c.coach} · {c.room}</small><small>{c.eligibility === 'Anyone' ? 'Open to all' : 'Active plan'} · Cancel {c.cancelHours ? c.cancelHours + 'h before' : 'before start'}</small></div>
          <div>{c.cancelled ? <Badge tone="bad">Cancelled</Badge> : <><Badge tone={c.taken < c.capacity ? 'good' : 'warn'}>{c.taken} / {c.capacity} booked</Badge><small>{c.waiting || 0} waiting</small></>}</div>
          {!c.cancelled && (self ? booked ? <div className="row"><Badge tone="good">{booked.status === 'waiting' ? 'Waitlisted' : booked.status === 'attended' ? 'Attended' : 'Booked'}</Badge>
            {booked.status !== 'attended' && <button className="link" onClick={() => set({ op: 'cancelBooking', classId: c.id, memberId: booked.memberId })}>Cancel</button>}</div> :
            <button className="btn primary" disabled={busy} onClick={() => run('training.book', { classId: c.id }, 'Booking updated')}>{c.taken < c.capacity ? 'Book a spot' : 'Join waitlist'}</button> :
            <div className="tr-actions"><button className="btn" onClick={() => set({ op: 'roster', classId: c.id })}>Roster</button>
              {edit && !finished && <button className="link" onClick={() => set({ op: 'cancelClass', classId: c.id })}>Cancel class</button>}</div>)}
        </div>
      })}
    </section>)}
    {modal?.op === 'scheduleClass' && <Dialog title="Schedule a class" action={modal.op} close={close} submit="Schedule" after={(_: Data, f: Data) => setDay(f.day)}>
      <Field label="Class name"><input name="name" required maxLength={100} placeholder="e.g. Morning yoga" /></Field>
      <CoachOptions />
      <div className="form-grid">
        <Field label="Room"><input name="room" required placeholder="Studio A" /></Field>
        <Field label="Capacity"><input type="number" name="capacity" required min="1" max="500" defaultValue={12} /></Field>
        <Field label="First date"><input type="date" name="day" min={today} defaultValue={day < today ? today : day} required /></Field>
        <Field label="Start time"><input type="time" name="time" required /></Field>
        <Field label="Duration (min)"><input type="number" name="minutes" min="5" max="360" defaultValue={45} required /></Field>
        <Field label="Repeat weekly (weeks)"><input type="number" name="weeks" min="1" max="26" defaultValue={1} required /></Field>
        <Field label="Eligibility"><select name="eligibility"><option value="Active">Active gym plan</option><option>Anyone</option></select></Field>
        <Field label="Cancel before (hours)"><input type="number" name="cancelHours" min="0" max="168" defaultValue={2} required /></Field>
      </div>
      <p className="muted">Enter 1 week for a single class. All dates are checked for trainer and room conflicts.</p>
    </Dialog>}
    {slot && modal?.op === 'roster' && <Drawer title={slot.name + ' · Roster'} onClose={close}><div className="stack">
      <p>{fmt(slot.day)} · {localTime(slot.time)} · {slot.taken}/{slot.capacity} booked</p>
      {edit && !classFinished(slot, today, time) && <form className="stack" key={roster(slot.id).length} onSubmit={async e => {
        e.preventDefault()
        await run('training.book', { classId: slot.id, memberId: new FormData(e.currentTarget).get('memberId') }, 'Roster updated')
      }}>
        <MemberPicker exclude={roster(slot.id).map((r: Data) => r.memberId)} />
        <button className="btn primary" disabled={busy}><UserRoundPlus size={18} />{slot.taken >= slot.capacity ? 'Add to waitlist' : 'Add walk-in'}</button>
      </form>}
      {!roster(slot.id).length && <Empty title="No bookings" text="New bookings appear here in order." />}
      <div className="tr-list">{roster(slot.id).map((r: Data) => <div key={r.id} className="between">
        <div><strong>{memberOf(b, r.memberId)?.name || 'Member'}</strong><small>{r.status === 'waiting' ? 'Waitlist' : r.status === 'attended' ? 'Attended' : 'Booked'}</small></div>
        {edit && r.status !== 'attended' && <div className="row">
          {slot.day === today && r.status === 'booked' && can(user, 'checkin.edit') && <button className="btn small" disabled={busy} onClick={() => run('training.attend', { classId: slot.id, memberId: r.memberId }, 'Attendance recorded')}>Check in</button>}
          <button className="link" onClick={() => set({ op: 'cancelBooking', classId: slot.id, memberId: r.memberId })}>Cancel</button>
        </div>}
      </div>)}</div>
    </div></Drawer>}
    {slot && ['cancelClass', 'cancelBooking'].includes(modal?.op) && <Dialog title={modal.op === 'cancelClass' ? 'Cancel this class?' : 'Cancel this booking?'} action={modal.op} close={close} submit="Confirm cancellation" danger values={{ classId: slot.id, memberId: modal.memberId }}>
      <p>{slot.name} · {fmt(slot.day)} · {localTime(slot.time)}</p>
      {modal.op === 'cancelClass' ? <Reason /> : <p>Any available seat will be offered to the next eligible person on the waitlist.</p>}
    </Dialog>}
  </div>
}

function packsFor(b: Data, memberId?: string) {
  return (b.terms || []).filter((t: Data) => t.type === 'PT' && (!memberId || t.memberId === memberId))
    .sort((a: Data, b: Data) => b.start.localeCompare(a.start))
}
function validToday(t: Data, today: string) {
  return t.start <= today && t.end >= today && (!t.cancelled || t.cancelled > today) && !(t.frozenFrom && t.frozenFrom <= today && t.frozenUntil >= today)
}
function usage(b: Data, pack: Data) {
  return (b.appointments || []).filter((s: Data) => s.termId === pack.id && s.status === 'completed').sort(dateOrder)
}

function Transfer({ close }: { close: () => void }) {
  const { b, busy } = useApp()
  const [q, set] = useState('')
  const [ids, choose] = useState<string[]>([])
  const rows = b.members.filter((m: Data) => !m.left && [m.name, m.mobile, m.number].join(' ').toLowerCase().includes(q.toLowerCase()))
  return <Dialog title="Assign clients" action="transfer" close={close} values={(f: Data) => ({ memberIds: ids, trainerId: f.trainerId === 'none' ? '' : f.trainerId })} submit={'Update ' + ids.length + ' clients'}>
    <CoachOptions unassign />
    <p className="muted">Future PT appointments move with each client. Completed sessions keep the original trainer. Cancel upcoming sessions before unassigning.</p>
    <Field label="Find clients"><input type="search" placeholder="Name, mobile or member number" value={q} onChange={e => set(e.target.value)} /></Field>
    <div className="between"><strong>{ids.length} selected</strong><button type="button" className="link" onClick={() => choose([])}>Clear</button></div>
    <div className="tr-list">{rows.map((m: Data) => <label key={m.id} className="row"><input type="checkbox" checked={ids.includes(m.id)} disabled={busy}
      onChange={e => choose(e.target.checked ? [...ids, m.id] : ids.filter(x => x !== m.id))} />
      <span>{m.name} · {m.number}<small>{trainers(b).find((s: Data) => s.id === m.trainerId)?.name || 'No trainer'}</small></span>
    </label>)}</div>
    {!rows.length && <Empty title="No matching clients" text="Try another name or member number." />}
  </Dialog>
}

function PackDetail({ memberId }: { memberId: string }) {
  const { b, user, today, time = '00:00' } = useApp()
  const [modal, set] = useState<Data>()
  const close = () => set(undefined)
  const packs = packsFor(b, memberId)
  const edit = can(user, 'clients.edit')
  if (!packs.length) return <Empty title="No personal training pack" text="A PT plan adds session credits. Gym visits never use credits." />
  const appointment = modal?.slot
  return <div className="stack tr-area">
    {packs.map((pack: Data) => {
      const done = usage(b, pack), used = pack.used ?? done.length, remaining = pack.sessions - used
      const list = forClient(b.appointments, memberId).filter((s: Data) => s.termId === pack.id).sort(dateOrder)
      const scheduled = list.filter(s => s.status === 'scheduled').length
      return <section key={pack.id} className="card pad stack">
        <div className="between"><div><h3>{pack.name}</h3><small>{fmt(pack.start)} – {fmt(pack.end)}</small></div>
          <Badge tone={remaining ? 'good' : 'neutral'}>{remaining} left</Badge></div>
        <div className="tr-credits" role="img" aria-label={used + ' of ' + pack.sessions + ' sessions used'}>
          {Array.from({ length: Math.min(pack.sessions, 60) }, (_, i) => <i key={i} className={i < Math.round(used * Math.min(pack.sessions, 60) / pack.sessions) ? 'tr-highlight' : ''} />)}
        </div>
        <div>{used}/{pack.sessions} used · {scheduled} scheduled
          {done.length > 0 && <small>Last completed {fmt(done.at(-1).day)} at {localTime(done.at(-1).completedTime)} · {done.at(-1).coach}</small>}</div>
        {edit && remaining > scheduled && pack.end >= today && (!pack.cancelled || pack.cancelled > today) &&
          <button className="btn" onClick={() => set({ op: 'schedulePT', pack })}><Plus size={16} />Schedule session</button>}
        {list.length > 0 && <div className="tr-list">{list.map(s => <div className="stack" key={s.id}>
          <div className="between"><b>{fmt(s.day)} · {localTime(s.time)}</b><Badge tone={s.status === 'completed' ? 'good' : 'neutral'}>{s.status}</Badge></div>
          <div>{s.coach} · {s.minutes} min{s.note && <small>{s.note}</small>}</div>
          {edit && s.status === 'scheduled' && <div className="row">
            {s.day === today && s.time <= time && <button className="btn primary small" onClick={() => set({ op: 'completePT', slot: s })}>Complete</button>}
            <button className="link" onClick={() => set({ op: 'schedulePT', pack, slot: s })}>Reschedule</button>
            <button className="link" onClick={() => set({ op: 'cancelPT', slot: s })}>Cancel</button>
          </div>}
          {edit && s.status === 'completed' && can(user, 'reverse') && <button className="link tr-danger" onClick={() => set({ op: 'reversePT', slot: s })}>Restore credit</button>}
        </div>)}</div>}
      </section>
    })}
    {modal?.op === 'schedulePT' && <Dialog action="schedulePT" title={appointment ? 'Reschedule PT' : 'Schedule PT'} close={close} submit="Save appointment" values={{ memberId, id: appointment?.id, termId: modal.pack.id }}>
      <p>{memberOf(b, memberId)?.name} · {modal.pack.name}</p>
      <div className="form-grid">
        <Field label="Date"><input type="date" required name="day" min={today > modal.pack.start ? today : modal.pack.start} max={modal.pack.end} defaultValue={appointment?.day || (today > modal.pack.start ? today : modal.pack.start)} /></Field>
        <Field label="Start"><input type="time" name="time" required defaultValue={appointment?.time || time} /></Field>
      </div>
      <Field label="Minutes"><input type="number" min="5" max="240" required name="minutes" defaultValue={appointment?.minutes || 45} /></Field>
      <Field label="Session note"><textarea name="note" defaultValue={appointment?.note} maxLength={600} /></Field>
      <p className="muted">Scheduling reserves one credit. Only completion counts it as used.</p>
    </Dialog>}
    {appointment && modal.op !== 'schedulePT' && <Dialog title={modal.op === 'completePT' ? 'Complete this session?' : modal.op === 'cancelPT' ? 'Cancel this session?' : 'Restore one credit?'} close={close} action={modal.op} values={{ id: appointment.id }} submit="Confirm" danger={modal.op !== 'completePT'}>
      <p>{memberOf(b, memberId)?.name} · {fmt(appointment.day)} · {localTime(appointment.time)} · {appointment.coach}</p>
      {modal.op === 'completePT' ? <><p>One credit will be used.</p><Field label="Session note"><textarea name="note" defaultValue={appointment.note} maxLength={600} /></Field></> : <Reason />}
    </Dialog>}
  </div>
}

function Clients({ initial }: { initial?: string }) {
  const { b, user, today, openMember } = useApp()
  const [selected, select] = useState(initial || '')
  const [tab, setTab] = useState('PT')
  const [transfer, show] = useState(false)
  const [filter, change] = useState(user.role === 'trainer' ? user.id : '')
  const [q, search] = useState('')
  const month = today.slice(0, 7)
  const clients = b.members.filter((m: Data) => !m.left && (!filter || m.trainerId === filter))
  const packs = packsFor(b).filter((t: Data) => validToday(t, today) && clients.some((m: Data) => m.id === t.memberId))
  const rows = clients.filter((m: Data) => [m.name, m.number, m.mobile].join(' ').toLowerCase().includes(q.toLowerCase()))
  const appointments = (b.appointments || []).filter((s: Data) => !filter || s.trainerId === filter)
  const sessions = appointments.filter((s: Data) => s.day.startsWith(month) && s.status === 'completed')
  const schedule = appointments.filter((s: Data) => s.day === today && ['scheduled', 'completed'].includes(s.status)).sort(dateOrder)
  const selectedMember = rows.find((m: Data) => m.id === selected) || rows.find((m: Data) => m.id === schedule[0]?.memberId) || rows[0]
  const activeUnassigned = b.members.filter((m: Data) => !m.trainerId && !m.left && b.terms.some((t: Data) => t.memberId === m.id && t.type === 'Gym' && validToday(t, today))).length
  const attended = (key: string) => {
    const map = new Map<string, number>()
    for (const r of b.punches || []) if (r.staffId === key && r.day.startsWith(month)) map.set(r.day, 1)
    for (const r of b.attendance || []) if (r.staffId === key && r.day.startsWith(month)) map.set(r.day, r.status === 'Present' ? 1 : r.status === 'Half day' ? .5 : 0)
    return [...map.values()].reduce((sum, n) => sum + n, 0)
  }
  const staff = trainers(b).filter((s: Data) => !filter || s.id === filter)
  const pick = (id: string) => { select(id); setTab('PT') }
  return <div className="stack tr-area">
    <PageTitle title={user.role === 'trainer' ? 'My clients' : 'Trainers & clients'} subtitle={fmt(today) + (user.role !== 'trainer' ? ' · ' + activeUnassigned + ' active members without a trainer' : '')}>
      {can(user, 'members.edit') && user.role !== 'trainer' && <button className="btn primary" onClick={() => show(true)}><UserRoundPlus size={18} />Assign clients</button>}
    </PageTitle>
    {user.role !== 'trainer' && <div className="between">
      <select aria-label="Filter by trainer" className="tr-select" value={filter} onChange={e => { change(e.target.value); search(''); select('') }}>
        <option value="">All trainers & clients</option>{trainers(b).map((s: Data) => <option key={s.id} value={s.id}>{s.name}</option>)}
      </select>
      {filter && staff[0] && <span className="muted">Trainer · {staff[0].phone || 'No phone'} · Active login</span>}
    </div>}
    <div className="card tr-stats">{[[clients.length, 'Clients'], [packs.length, 'Active PT packs'], [user.role === 'trainer' ? b.sessionsThisMonth ?? sessions.length : sessions.length, 'Sessions this month'], [staff.reduce((n: number, s: Data) => n + attended(s.id), 0), 'Days present this month']].map(([n, label]) => <div key={label}><b>{n}</b><small>{label}</small></div>)}</div>
    <div className="tr-split">
      <div className="stack"><section className="card pad stack">
        <div className="between"><h3>Today’s appointments</h3><Badge tone="neutral">{schedule.length}</Badge></div>
        {schedule.length ? <div className="tr-list">{schedule.map((s: Data) => <button key={s.id} className="tr-choice" onClick={() => { search(''); pick(s.memberId) }}>
          <span><b>{memberOf(b, s.memberId)?.name || 'Member'}</b><small>{localTime(s.time)} · {s.minutes} min · {s.coach}</small></span>
          {s.status === 'completed' ? <CircleCheck size={20} /> : <Clock3 size={19} />}
        </button>)}</div> : <p className="muted">No sessions today.</p>}
      </section>
      <section className="card pad stack">
        <div className="between"><h3>Client list</h3><span className="muted">{packs.reduce((n: number, p: Data) => n + p.sessions - (p.used ?? usage(b, p).length), 0)} credits left</span></div>
        <input aria-label="Search clients" type="search" value={q} onChange={e => search(e.target.value)} placeholder="Find a client" />
        <div className="tr-list tr-scroll">{rows.map((m: Data) => {
          const pack = packs.find((p: Data) => p.memberId === m.id)
          return <button key={m.id} className={'tr-choice ' + (selectedMember?.id === m.id ? 'tr-selected' : '')} aria-pressed={selectedMember?.id === m.id} onClick={() => pick(m.id)}>
            <Avatar name={m.name} photo={m.photo} /><span><b>{m.name}</b><small>{m.number} · {pack ? pack.sessions - (pack.used ?? usage(b, pack).length) + ' credits left' : 'No active PT'}</small></span>
          </button>
        })}</div>
        {!rows.length && <Empty title="No clients found" text="Check your filters or trainer assignments." />}
      </section></div>
      {selectedMember && <section className="stack" key={selectedMember.id}>
        <div className="card pad stack">
          <div className="between"><div className="tr-person"><Avatar name={selectedMember.name} photo={selectedMember.photo} /><span><h3>{selectedMember.name}</h3><small>{selectedMember.number} · {selectedMember.goal || 'No goal set'}</small></span></div>
            {can(user, 'members') && <button className="link" onClick={() => openMember(selectedMember.id)}>Profile</button>}</div>
          <div className="tabs">{['PT', 'Progress', 'Workout & diet'].map(name => <button key={name} className={tab === name ? 'active' : ''} onClick={() => setTab(name)}>{name}</button>)}</div>
        </div>
        {tab === 'PT' ? <PackDetail memberId={selectedMember.id} /> : tab === 'Progress' ? <Progress memberId={selectedMember.id} /> : <Workout memberId={selectedMember.id} />}
      </section>}
    </div>
    {transfer && <Transfer close={() => show(false)} />}
  </div>
}

const measures = { weight: 'Weight (kg)', fat: 'Body fat (%)', chest: 'Chest (in)', waist: 'Waist (in)', hips: 'Hips (in)', biceps: 'Biceps (in)', thigh: 'Thigh (in)' }
function WeightTrend({ rows }: { rows: Data[] }) {
  const data = rows.filter(r => r.weight != null)
  if (!data.length) return <Empty title="No weight recorded" text="Add a reading to begin tracking change." />
  const values = data.map(r => r.weight)
  const low = Math.min(...values), high = Math.max(...values), change = +(values.at(-1) - values[0]).toFixed(2)
  const n = data.length, width = Math.max(300, n * 88)
  const points = data.map((r, i) => ({ x: n === 1 ? width / 2 : 42 + (width - 84) * i / (n - 1), y: high === low ? 86 : 138 - 98 * (r.weight - low) / (high - low) }))
  return <div className="stack">
    <div className="between"><div><small>Latest weight</small><b className="tr-number">{values.at(-1)} kg</b></div>
      {n > 1 && <div className="right"><small>Since {values[0]} kg on {fmt(data[0].day)}</small><b className="tr-number">{change > 0 ? '+' : ''}{change} kg</b></div>}</div>
    {n === 1 ? <p className="muted">One reading on {fmt(data[0].day)}. A second reading will show change.</p> : <div className="tr-overflow">
      <svg role="img" aria-label="Weight in kilograms by recording date. Values are in the table below." viewBox={'0 0 ' + width + ' 186'} style={{ minWidth: width, width: '100%', maxHeight: 260 }}>
        {[40, 89, 138].map(y => <line key={y} x1={10} x2={width - 10} y1={y} y2={y} stroke="var(--line)" strokeDasharray="4 4" />)}
        <polyline points={points.map(p => p.x + ',' + p.y).join(' ')} fill="none" stroke="var(--primary)" strokeWidth="3" />
        {points.map(({ x, y }, i) => <g key={i} textAnchor="middle" fill="var(--ink)" fontSize="13">
          <circle cx={x} cy={y} r={5} stroke="white" strokeWidth={2} fill="var(--primary)" />
          <text x={x} y={y - 13} fontWeight={650}>{values[i]}</text><text x={x} y={173}>{fmt(data[i].day).slice(0, 6)}</text>
        </g>)}
      </svg>
    </div>}
  </div>
}
function Progress({ memberId }: { memberId: string }) {
  const { b, user, today } = useApp()
  const [reading, set] = useState<Data>()
  const rows = forClient(b.measurements, memberId).sort((a, b) => a.day.localeCompare(b.day))
  const edit = can(user, 'clients.edit')
  return <div className="stack tr-area">
    <section className="card pad stack">
      <div className="between"><h3>Weight progress</h3>{edit && <button className="btn primary" onClick={() => set({})}><Plus size={16} />Add reading</button>}</div>
      <WeightTrend rows={rows} />
    </section>
    {!!rows.length && <section className="card">
      <h3 className="tr-title">Measurement history</h3>
      <div className="table-wrap"><table><thead><tr><th>Date</th>{Object.values(measures).map(label => <th key={label} className="right">{label}</th>)}{edit && <th>Action</th>}</tr></thead>
        <tbody>{[...rows].reverse().map(r => <tr key={r.id}><td>{fmt(r.day)}</td>{Object.keys(measures).map(k => <td className="right" key={k}>{r[k] ?? '—'}</td>)}
          {edit && <td><button className="link" onClick={() => set(r)}>Correct</button></td>}</tr>)}</tbody></table></div>
    </section>}
    {reading && <Dialog title={reading.id ? 'Correct reading' : 'New reading'} close={() => set(undefined)} action="measurement" values={{ memberId, id: reading.id }} submit="Save reading">
      <Field label="Measurement date"><input type="date" name="day" required max={today} defaultValue={reading.day || today} /></Field>
      <div className="form-grid">{Object.entries(measures).map(([key, label]) => <Field label={label} key={key}><input type="number" name={key} step="0.01" min="0.01" max={key === 'weight' ? 650 : key === 'fat' ? 80 : 150} defaultValue={reading[key]} /></Field>)}</div>
      {reading.id && <Reason label="Why is this being corrected?" />}
    </Dialog>}
  </div>
}

function ChartBody({ chart }: { chart: Data }) {
  return <div className="stack tr-content">
    <div className="row"><Badge tone="info">{chart.type}</Badge><b>{chart.name}</b></div>
    {chart.sections.filter(filled).map((section: Data, i: number) => <div key={i}>
      <h4>{section.title}</h4>
      <ul>{section.lines.split(/\r?\n/).filter((x: string) => x.trim()).map((x: string, j: number) => <li key={j}>{x}</li>)}</ul>
    </div>)}
    {!chart.sections.some(filled) && <p className="muted">Add a heading and at least one line to preview a section.</p>}
  </div>
}

function ChartEditor({ initial, assign, memberId, close }: any) {
  const { today } = useApp()
  const [name, rename] = useState(initial?.name || '')
  const [type, setType] = useState(initial?.type || 'Workout')
  const [sections, update] = useState<Data[]>(initial?.sections || [{ title: '', lines: '' }])
  const [preview, toggle] = useState(false)
  const field = type === 'Workout' ? 'Training day' : type === 'Diet' ? 'Meal' : 'Heading'
  const hint = type === 'Workout' ? 'One exercise per line, including sets, reps, load, duration or cues.' : type === 'Diet' ? 'One food or portion per line.' : 'General tips only. Never enter personal details.'
  function move(i: number, by: number) {
    const copy = [...sections]
    copy.splice(i + by, 0, ...copy.splice(i, 1))
    update(copy)
  }
  return <Dialog title={assign ? 'Personalize & assign' : initial?.id ? 'Edit chart' : 'New chart'} wide close={close}
    action={assign ? 'assignChart' : 'saveChart'} submit={assign ? 'Assign private copy' : 'Save draft'}
    values={{ id: initial?.id, type, name, sections, ...(memberId && { memberId }) }}>
    {assign ? <>
      {!memberId && <MemberPicker />}
      <div className="form-grid">
        <Field label="From"><input type="date" name="start" required defaultValue={today} /></Field>
        <Field label="Through"><input type="date" name="end" required defaultValue={todayPlus(today, 27)} /></Field>
      </div>
      <Field label="Private note for member"><textarea name="note" maxLength={600} /></Field>
      <p className="muted">This copy replaces any overlapping {type.toLowerCase()} assignment, keeping its history. Changes here never edit the template.</p>
    </> : <div className="form-grid">
      <Field label="Chart name"><input required maxLength={100} value={name} onChange={e => rename(e.target.value)} /></Field>
      <Field label="Type"><select value={type} onChange={e => setType(e.target.value)}><option>Workout</option><option>Diet</option><option>Tip</option></select></Field>
    </div>}
    <div className="between"><h3>{assign ? name : 'Content'}</h3><button type="button" className="link" onClick={() => toggle(!preview)}>{preview ? 'Back to edit' : 'Preview'}</button></div>
    {preview ? <ChartBody chart={{ name, type, sections }} /> : <>
      <p className="muted">{hint}</p>
      {sections.map((s, i) => <div className="card pad stack" key={i}>
        <Field label={field + ' ' + (i + 1)}><input value={s.title} maxLength={80} onChange={e => update(sections.map((x, index) => i === index ? { ...x, title: e.target.value } : x))} /></Field>
        <Field label={type === 'Workout' ? 'Exercises' : type === 'Diet' ? 'Foods & portions' : 'Tip'}>
          <textarea rows={5} maxLength={2500} value={s.lines} onChange={e => update(sections.map((x, index) => i === index ? { ...x, lines: e.target.value } : x))} />
        </Field>
        <div className="row">
          <button type="button" className="icon-btn" aria-label="Move section up" disabled={!i} onClick={() => move(i, -1)}><ArrowUp size={17} /></button>
          <button type="button" className="icon-btn" aria-label="Move section down" disabled={i === sections.length - 1} onClick={() => move(i, 1)}><ArrowDown size={17} /></button>
          <button type="button" className="btn small" disabled={sections.length >= 30} onClick={() => update([...sections.slice(0, i + 1), { ...s }, ...sections.slice(i + 1)])}><Copy size={16} />Duplicate</button>
          <button type="button" className="icon-btn tr-danger" aria-label="Delete section" onClick={() => update(sections.filter((_, index) => index !== i))}><Trash2 size={17} /></button>
        </div>
      </div>)}
      <button type="button" className="btn" disabled={sections.length >= 30} onClick={() => update([...sections, { title: '', lines: '' }])}><Plus size={16} />Add {field.toLowerCase()}</button>
    </>}
  </Dialog>
}

function Fitness() {
  const { b } = useApp()
  const [filter, set] = useState('All')
  const rows = (b.publicCharts || []).filter((x: Data) => filter === 'All' || x.type === filter)
  return <div className="stack tr-area">
    <PageTitle title="Fitness Corner" subtitle={'Free workouts, meals and tips from ' + b.name} />
    <div className="tabs">{['All', 'Workout', 'Diet', 'Tip'].map(label => <button key={label} className={filter === label ? 'active' : ''} onClick={() => set(label)}>{label}</button>)}</div>
    {rows.map((chart: Data) => <section key={chart.id} className="card pad"><ChartBody chart={chart} /></section>)}
    {!rows.length && <Empty title="No charts here yet" text="Ask the gym about upcoming plans." />}
    <p className="muted">These are general examples. Ask a qualified professional about your personal exercise or nutrition needs.</p>
  </div>
}

function Charts() {
  const { b, user, run, busy } = useApp()
  const [modal, set] = useState<Data>()
  const [archived, archive] = useState(false)
  const close = () => set(undefined)
  const rows = b.charts.filter((x: Data) => !!x.archived === archived)
  const edit = can(user, 'charts.edit')
  return <div className="stack tr-area">
    <PageTitle title="Workout & diet" subtitle="Build templates, assign private copies and curate Fitness Corner.">
      {edit && <button className="btn primary" onClick={() => set({ op: 'edit' })}><Plus size={16} />New chart</button>}
    </PageTitle>
    <div className="tabs"><button className={archived ? '' : 'active'} onClick={() => archive(false)}>Templates</button><button className={archived ? 'active' : ''} onClick={() => archive(true)}>Archived</button></div>
    {!rows.length && <Empty title={archived ? 'No archived charts' : 'No templates yet'} text="Create a chart and preview it before assigning." />}
    <div className="tr-library">{rows.map((chart: Data) => {
      const publicCopy = b.publicCharts?.find((x: Data) => x.id === chart.id)
      const publish = can(user, 'settings.edit')
      return <section className="card pad stack" key={chart.id}>
        <div className="between"><div className="row">
          <div className="tr-icon">{chart.type === 'Workout' ? <Dumbbell size={22} /> : chart.type === 'Diet' ? <Utensils size={21} /> : <HeartPulse size={21} />}</div>
          <div><b>{chart.name}</b><small>{chart.type} · {chart.sections.filter(filled).length} sections · v{chart.version}</small></div>
        </div><Badge tone={publicCopy ? 'good' : 'neutral'}>{publicCopy ? 'Public v' + publicCopy.version : 'Draft'}</Badge></div>
        <div className="row">
          <button className="btn small" onClick={() => set({ op: 'preview', chart })}>Preview</button>
          {edit && !archived && <>
            <button className="link" onClick={() => set({ op: 'edit', chart })}>Edit</button>
            <button className="link" onClick={() => set({ op: 'edit', chart: { ...chart, id: undefined, name: chart.name + ' copy' } })}>Duplicate</button>
            {chart.type !== 'Tip' && <button className="link" onClick={() => set({ op: 'assign', chart })}>Assign</button>}
            {publish && publicCopy?.version !== chart.version && <button className="link" onClick={() => set({ op: 'publish', chart })}>{publicCopy ? 'Update public copy' : 'Publish'}</button>}
            {publish && publicCopy && <button className="link" onClick={() => set({ op: 'unpublish', chart })}>Unpublish</button>}
          </>}
          {edit && <button className="link" disabled={busy} onClick={() => run('training.archiveChart', { id: chart.id }, archived ? 'Restored' : 'Archived')}>{archived ? 'Restore' : 'Archive'}</button>}
        </div>
        {publicCopy && <small>Only the approved version appears in Fitness Corner. Archive does not remove it.</small>}
      </section>
    })}</div>
    {['edit', 'assign'].includes(modal?.op) && <ChartEditor initial={modal.chart} assign={modal.op === 'assign'} close={close} />}
    {modal?.op === 'preview' && <Drawer title="Chart preview" onClose={close}><ChartBody chart={modal.chart} /></Drawer>}
    {['publish', 'unpublish'].includes(modal?.op) && <Dialog title={modal.op === 'publish' ? 'Publish to Fitness Corner?' : 'Remove from Fitness Corner?'} close={close} action="publishChart"
      submit={modal.op === 'publish' ? 'Publish now' : 'Unpublish'} values={{ id: modal.chart.id, publish: modal.op === 'publish' }}>
      <ChartBody chart={modal.op === 'publish' ? modal.chart : b.publicCharts.find((x: Data) => x.id === modal.chart.id)} />
      {modal.op === 'publish' && <label className="row"><input required type="checkbox" />I reviewed this public copy and it has no personal information.</label>}
    </Dialog>}
  </div>
}

function Workout({ memberId }: { memberId: string }) {
  const { b, user, today } = useApp()
  const [modal, set] = useState<Data>()
  const close = () => set(undefined)
  const assigned = forClient(b.assignments, memberId).sort((a, b) => b.start.localeCompare(a.start))
  const current = assigned.filter(a => !a.withdrawn && a.start <= today && a.end >= today)
  const other = assigned.filter(a => !current.includes(a))
  const edit = can(user, 'charts.edit'), self = user.role === 'member'
  const templates = (b.charts || []).filter((x: Data) => !x.archived && x.type !== 'Tip')
  return <div className="stack tr-area">
    <div className="between"><h3>Workout & diet</h3>{edit && <button className="btn" onClick={() => set({ op: 'choose' })}><Plus size={16} />Assign chart</button>}</div>
    {!current.length && <Empty title="No active chart" text="Current workouts and meal plans will appear here." />}
    {current.map(a => <section className="card pad stack" key={a.id}>
      <small>{fmt(a.start)} – {fmt(a.end)} · {a.author}</small><ChartBody chart={a} />
      {a.note && <p className="tr-note">{a.note}</p>}
      {self && a.type === 'Workout' && (a.log?.some((l: Data) => l.day === today) ? <Badge tone="good">Completed today</Badge> :
        <button className="btn primary" onClick={() => set({ op: 'finishWorkout', a })}><Check size={16} />Mark complete</button>)}
      {a.log?.length > 0 && <details><summary>{a.log.length} workout days</summary>
        {a.log.map((l: Data) => <p key={l.day}>{fmt(l.day)} · {l.note || 'Completed'}</p>)}</details>}
      {edit && <button className="link tr-danger" onClick={() => set({ op: 'withdrawChart', a })}>Withdraw assignment</button>}
    </section>)}
    {other.length > 0 && <details className="card pad"><summary>Upcoming & previous charts ({other.length})</summary><div className="tr-list">{other.map(a => <div className="stack" key={a.id}>
      <b>{a.name} · v{a.version}</b><small>{fmt(a.start)} – {fmt(a.end)} · {a.author} · {a.withdrawn ? 'Withdrawn' : a.start > today ? 'Upcoming' : 'Ended'}</small>
      <div className="row"><button className="link" onClick={() => set({ op: 'preview', a })}>View</button>
        {edit && !a.withdrawn && a.start > today && <button className="link" onClick={() => set({ op: 'withdrawChart', a })}>Withdraw</button>}</div>
    </div>)}</div></details>}
    {modal?.op === 'choose' && <Drawer title="Choose a template" onClose={close}><div className="tr-list">
      {templates.map((x: Data) => <button key={x.id} className="tr-choice" onClick={() => set({ op: 'assign', chart: x })}><b>{x.name}</b><small>{x.type}</small></button>)}
      {!templates.length && <Empty title="No saved templates" text="Create a template in Workout & diet first." />}
    </div></Drawer>}
    {modal?.op === 'assign' && <ChartEditor initial={modal.chart} assign memberId={memberId} close={close} />}
    {modal?.op === 'preview' && <Drawer title="Private chart" onClose={close}><ChartBody chart={modal.a} /></Drawer>}
    {['finishWorkout', 'withdrawChart'].includes(modal?.op) && <Dialog title={modal.op === 'finishWorkout' ? 'Complete today’s workout' : 'Withdraw assignment?'} action={modal.op} close={close} values={{ id: modal.a.id }} submit="Confirm">
      <p>{modal.a.name} · {fmt(today)}</p>{modal.op === 'finishWorkout' && <Field label="Note for your trainer"><textarea name="note" maxLength={600} /></Field>}
    </Dialog>}
    {self && <PackDetail memberId={memberId} />}
  </div>
}

export function Training({ page, memberId, id }: Props) {
  const { user } = useApp()
  const key = user.memberId || memberId || id
  switch (page) {
    case 'gate': return <Gate />
    case 'checkin': return <Visits />
    case 'attendance': return <Visits memberId={key} />
    case 'classes': return <Classes />
    case 'clients': return <Clients initial={key} />
    case 'pt': return <PackDetail memberId={key} />
    case 'progress': return <Progress memberId={key} />
    case 'charts': return <Charts />
    case 'fitness': return <Fitness />
    case 'workout': return <Workout memberId={key} />
    default: return null
  }
}
