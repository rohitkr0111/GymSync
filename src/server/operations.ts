import { createHash, createHmac, randomBytes } from 'node:crypto'
import { id, assert, addDays, diff, due, paise, phone, requireAccess, date, type Ctx } from './core.ts'
import { postPayment } from './ledger.ts'

const digest = (o: any) => createHash('sha256').update(JSON.stringify(o)).digest('hex')
const normalize = (s: any) => String(s ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase()
function clean(s: any, max = 240, required = false) {
  const t = String(s ?? '').trim()
  assert(t.length <= max && (!required || !!t), required ? 'Enter a value (up to ' + max + ' characters).' : 'Text is too long.')
  return t
}
function integer(v: any, min = 0, max = 1000000) {
  assert(Number.isSafeInteger(Number(v)) && String(v).trim() && +v >= min && +v <= max, 'Enter a whole number from ' + min + ' to ' + max + '.')
  return Number(v)
}
function cash(v: any, positive = false) {
  const s = String(v ?? '').trim().replace(/^₹\s*/, '').replace(/,/g, '') || '0'
  assert(/^\d{1,9}(?:\.\d{1,2})?$/.test(s), 'Use a positive amount with at most two decimal places.')
  const n = paise(s)
  assert(!positive || n > 0, 'Amount must be positive.')
  return n
}
function method(v: any) {
  const result = ['Cash', 'UPI', 'Bank', 'Card'].find(s => normalize(s) === normalize(v))
  assert(result, 'Choose Cash, UPI, Bank or Card.')
  return result!
}
function past(v: any, today: string) {
  const d = date(v)
  assert(d <= today, 'This date cannot be in the future.')
  return d
}
function legacyDate(s: any) {
  const d = String(s ?? '').trim()
  const m = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/.exec(d)
  return date(m ? [m[3], m[2].padStart(2, '0'), m[1].padStart(2, '0')].join('-') : d)
}
function userRecord(b: any, staffId: string) {
  const person = b.staff.find((x: any) => x.id === staffId)
  assert(person, 'Staff record not found.', 404)
  return person
}

// Only content that can be rolled back is fingerprinted. An edit, payment, visit
// or other activity on an affected household makes the import non-reversible.
function fingerprint(b: any, jobId: string) {
  const tables = ['members', 'terms', 'bills', 'payments', 'visits', 'claims', 'reservations', 'appointments', 'assignments', 'measurements', 'feedback', 'leads', 'requests']
  const touched = new Set<string>()
  for (const key of tables) for (const r of b[key] || []) if (r.importId === jobId) touched.add(r.memberId || r.id)
  return digest(tables.map(k => (b[k] || []).filter((r: any) => touched.has(r.id) || touched.has(r.memberId) || touched.has(r.referrerId))))
}

// Stage the entire batch in isolation. Identical previews and commits run the
// same parser; an invalid row never creates a partial member/term.
function loadHistory(ctx: Ctx, p: any, commit: boolean) {
  const { b, today, user } = ctx
  assert(Array.isArray(p.rows) && p.rows.length > 0 && p.rows.length <= 5000, 'Choose a file with 1–5,000 rows.')
  const jobId = id()
  const names = new Map<string, any[]>(), numbers = new Map<string, any>(), phones = new Map<string, any[]>()
  const byMember = new Map<string, any[]>(), bills = new Map<string, any>(), paid = new Map<string, number>()
  const originalReceipts = new Set<string>(), references = new Set<string>()
  const add = (map: Map<string, any[]>, key: string, value: any) => {
    const list = map.get(key) || []; list.push(value); map.set(key, list)
  }
  for (const plan of b.plans) add(names, normalize(plan.name), plan)
  for (const m of b.members) { numbers.set(normalize(m.number),m); add(phones, m.mobile,m) }
  for (const t of b.terms) add(byMember,t.memberId,t)
  for (const v of b.bills) bills.set(v.id,v)
  for (const r of b.payments) {
    paid.set(r.billId,(paid.get(r.billId)||0) + r.amount)
    if (r.oldReceipt) originalReceipts.add(normalize(r.oldReceipt))
    if (r.reference && r.kind === 'payment') references.add(normalize(r.reference))
  }
  const previous = new Set(b.imports.filter((j:any) => !j.rolledBack).flatMap((j:any) => j.keys))
  const keys: string[] = [], result: any[] = []
  const batch: Record<string, any[]> = {members:[],terms:[],bills:[],payments:[]}
  let seq = b.members.length
  let skipped = 0, rejected = 0, matched = 0
  for (let i = 0; i < p.rows.length; i++) {
    const row = p.rows[i]
    try {
      assert(row && typeof row === 'object' && !Array.isArray(row),'Missing fields.')
      const name = clean(row.name,100,true), mobile = phone(row.mobile)
      const number = clean(row.number,48)
      const key = digest(Object.keys(row).sort().filter(k => normalize(row[k])).map(k=>[k,normalize(k==='mobile'?mobile:row[k])]))
      if (previous.has(key)) { result.push({status:'Skipped', reason:'This exact row is already in history.'}); skipped++; continue }
      const samePhone = phones.get(mobile) || []
      const byNumber = number && numbers.get(normalize(number))
      assert(samePhone.length < 2 || !!byNumber,'Shared mobile. Specify an existing member number to confirm identity.')
      const existing = byNumber || samePhone[0]
      if (existing) {
        assert(existing.mobile === mobile && normalize(existing.name) === normalize(name), 'Name or mobile conflicts with another member. Review identity.')
        assert(!number || normalize(existing.number) === normalize(number), 'This mobile belongs to another member number.')
      }
      const birth = row.birth ? past(legacyDate(row.birth),today) : ''
      const start = row.start ? legacyDate(row.start) : ''
      const joined = row.joined ? past(legacyDate(row.joined),today) : start || today
      assert(joined <= today && (!birth || birth < joined),'Check joining date and birth date.')
      const email = clean(row.email,160)
      assert(!email || /^\S+@\S+\.\S+$/.test(email),'Check email format.')
      const notes = clean(row.notes,1500)
      const member = existing || { id:id(), number, name, mobile, joined, birth, email, address:clean(row.address,500), emergency:row.emergency?phone(row.emergency):'', gender:clean(row.gender,32), notes, photo:'', trainerId:'', referrerId:'', left:'', reminders:false, medical:'', goal:'', card:id(), legacy:true, importId:jobId }
      let term: any, bill: any, payment: any
      const amount = cash(row.paid)
      if (!normalize(row.plan)) {
        assert(!start && !row.end && !amount && !cash(row.fee) && !cash(row.discount) && !row.paymentDate && !row.oldReceipt,'Map a plan for this membership or payment.')
      } else {
        const plans = names.get(normalize(row.plan))
        assert(plans?.length === 1, 'Plan not found or ambiguous. Use the exact name of one branch plan.')
        const plan = plans![0]
        assert(start && start <= today,'Enter a historical start date.')
        const end = row.end ? legacyDate(row.end) : addDays(start,plan.days - 1)
        assert(end >= start, 'End is before start.')
        const terms = byMember.get(member.id) || []
        term = terms.find(t=>t.planId === plan.id && t.start === start && t.end === end)
        if (term) {
          bill = bills.get(term.billId)
          assert(bill && !term.cancelled && !bill.void, 'Closed term. Check the plan and dates.')
          assert((!normalize(row.fee) || cash(row.fee) === bill.fee) && (!normalize(row.discount) || cash(row.discount) === bill.discount),'Installment fee or discount does not match this sale.')
          assert(amount, 'Term already exists. Supply an installment or skip this row.')
        } else {
          assert(!terms.some(t=>t.type === plan.type && t.start <= end && t.end >= start && (!t.cancelled || t.cancelled > start)), 'Term overlaps an existing membership.')
          const fee = normalize(row.fee) ? cash(row.fee) : plan.fee, discount = cash(row.discount)
          assert(discount <= fee, 'Discount exceeds fee.')
          term = {id:id(),memberId:member.id,planId:plan.id,type:plan.type,name:plan.name,start,end,sold:start,days:diff(end,start)+1,fee,joining:0,freeze:plan.freeze,sessions:plan.sessions,trainerId:member.trainerId,freezes:[],billId:id(),legacy:true,importId:jobId}
          bill = {id:term.billId,memberId:member.id,termId:term.id,title:plan.name,category:plan.type,date:start,start,end,fee,joining:0,discount,tax:0,total:fee-discount,legacy:true,importId:jobId}
        }
        if (amount) {
          assert(row.paymentDate,'Enter the actual payment date, not the import date.')
          const paidOn = past(legacyDate(row.paymentDate),today)
          const oldReceipt = clean(row.oldReceipt,90), reference = clean(row.reference,120)
          assert(!oldReceipt || !originalReceipts.has(normalize(oldReceipt)), 'Old receipt already used.')
          assert(!reference || !references.has(normalize(reference)), 'Payment reference already used.')
          const prior = paid.get(bill.id) || 0
          assert(prior + amount <= bill.total, 'Payments exceed this bill.')
          payment = {id:id(),billId:bill.id,memberId:member.id,date:paidOn,time:'00:00',amount,method:method(row.method),reference,note:notes,oldReceipt,receipt:'Legacy · '+(oldReceipt || jobId.slice(0,8)+'-'+(i+1)),kind:'payment',actor:user.name,identity:{name:b.name,city:b.city,address:b.address,phone:b.phone},person:{name:member.name,number:member.number,mobile},legacy:true,importId:jobId,prior,remaining:bill.total-prior-amount}
        } else assert(!row.paymentDate && !row.oldReceipt && !row.reference,'Payment details need a paid amount.')
      }
      if (!existing) {
        if (!number) {
          do { member.number = 'M'+String(++seq).padStart(4,'0') } while (numbers.has(normalize(member.number)))
        }
        numbers.set(normalize(member.number),member); add(phones,mobile,member); batch.members.push(member)
      } else matched++
      if (bill && !bills.has(bill.id)) { bills.set(bill.id,bill); add(byMember,member.id,term); batch.terms.push(term); batch.bills.push(bill) }
      if (payment) {
        batch.payments.push(payment); paid.set(bill.id,(paid.get(bill.id)||0)+amount)
        if (payment.oldReceipt) originalReceipts.add(normalize(payment.oldReceipt))
        if (payment.reference) references.add(normalize(payment.reference))
      }
      keys.push(key); previous.add(key)
      result.push({status:existing?'Matched':'New',reason:member.number + (payment?' · '+payment.receipt:'')})
    } catch (e:any) { rejected++; result.push({status:'Rejected',reason:e.message}) }
  }
  const counts = {added:batch.members.length,terms:batch.terms.length,payments:batch.payments.length,matched,skipped,rejected}
  const signature = digest([p.rows, counts, result.map(x=>x.status)])
  if (commit) {
    assert(signature === p.signature, 'Preview changed. Review the rows again before importing.',409)
    assert(!rejected,'Correct rejected rows before importing.')
    if (keys.length) {
      for (const table of Object.keys(batch)) b[table].push(...batch[table])
      b.imports.push({id:jobId,filename:clean(p.filename,240,true),date:today,actor:user.name,keys,hash:fingerprint(b,jobId),...counts})
    }
  }
  return {counts,signature,rows:commit?[]:result}
}

function stockMove(ctx:Ctx, product:any, quantity:number, reason:string, billId='') {
  const {b,today,user} = ctx
  assert(quantity !== 0 && product.stock + quantity >= 0, 'Not enough stock for '+product.name+'.',409)
  product.stock += quantity
  b.stock.push({id:id(),productId:product.id,quantity,date:today,actor:user.name,reason,billId,after:product.stock})
}
function retail(ctx:Ctx, op:string, p:any) {
  const {b,today,user} = ctx
  requireAccess(ctx,'shop.edit')
  const product = (key:string) => {
    const product = b.products.find((x:any)=>x.id===key)
    assert(product,'Product not found.',404)
    return product
  }
  if (op === 'product') {
    const sku = clean(p.sku,48,true).toUpperCase()
    assert(!b.products.some((x:any)=>x.sku===sku && x.id!==p.id),'SKU already exists.',409)
    const fields = {sku,name:clean(p.name,100,true),category:clean(p.category,60,true),price:cash(p.price,true),cost:cash(p.cost),low:integer(p.low)}
    if (p.id) Object.assign(product(p.id), fields)
    else {
      const x = {id:id(),...fields,stock:0}
      b.products.push(x)
      if (integer(p.stock)) stockMove(ctx,x,+p.stock,'Opening stock')
    }
    return {}
  }
  if (op === 'stock') {
    stockMove(ctx,product(p.id),integer(p.quantity,-1000000),clean(p.reason,150,true))
    return {}
  }
  if (op === 'sale') {
    assert(!p.memberId || b.members.some((m:any)=>m.id===p.memberId),'Unknown member.')
    assert(Array.isArray(p.items) && p.items.length && p.items.length<=100,'Add 1–100 products.')
    const seen = new Set(), items = p.items.map((line:any)=>{
      const x = product(line.productId), quantity = integer(line.quantity,1,10000)
      assert(!seen.has(x.id), 'Merge repeated cart lines.')
      seen.add(x.id)
      assert(quantity <= x.stock,'Not enough stock for '+x.name+'.',409)
      assert(x.price === line.price,'A price has changed. Review the cart.',409)
      return {productId:x.id,name:x.name,quantity,price:x.price,total:quantity*x.price}
    })
    const fee = items.reduce((n:number,x:any)=>n+x.total,0), discount = cash(p.discount)
    if (discount) requireAccess(ctx,'billing.edit')
    assert(Number.isSafeInteger(fee) && discount < fee,'Discount must be less than the order value.')
    const tax = Math.round((fee-discount)*(b.tax||0)/100)
    assert(p.quotedTotal===undefined || p.quotedTotal===fee-discount+tax,'The order total changed. Review the new amount.',409)
    const bill:any = {id:id(),memberId:p.memberId||'',termId:'',title:'Shop · '+items.map((x:any)=>x.name).join(', '),category:'Shop',date:today,fee,joining:0,discount,tax,total:fee-discount+tax,items}
    b.bills.push(bill)
    const r = postPayment(ctx,bill,{amount:bill.total,method:method(p.method),reference:clean(p.reference,120),note:'Counter sale'})
    for (const x of items) stockMove(ctx,product(x.productId),-x.quantity,'Sale · '+r.receipt,bill.id)
    return {paymentId:r.id}
  }
  requireAccess(ctx,'reverse')
  const bill = b.bills.find((x:any)=>x.id===p.billId && x.category==='Shop')
  assert(bill && !bill.returned && !bill.void,'Order is not available for return.',409)
  const original = b.payments.find((r:any)=>r.billId===bill.id && r.kind==='payment')
  assert(original && due(b,bill)===0,'Only a fully paid order can be returned.',409)
  const reason = clean(p.reason,200,true)
  const refund = postPayment(ctx,bill,{amount:-bill.total,kind:'refund',method:original.method,note:reason,originalId:original.id})
  bill.returned=true; bill.void=true; bill.returnDate=today; bill.returnedBy=user.name
  if (p.restock===true) for (const x of bill.items||[]) stockMove(ctx,product(x.productId),x.quantity,'Return · '+reason,bill.id)
  return {paymentId:refund.id}
}

const dayStates = ['Present','Half day','Absent','Leave','Week off']
const unit = (status:string) => status==='Present'||status==='Week off'?1:status==='Half day'?0.5:0
function shiftOn(b:any,staffId:string,day:string) {
  return b.shifts.filter((s:any)=>s.staffId===staffId && s.effective<=day).sort((a:any,c:any)=>c.effective.localeCompare(a.effective))[0]
}
function businessDays(month:string) {
  assert(/^\d{4}-\d\d$/.test(month),'Choose a month.')
  const first = date(month+'-01'), next = addDays(first,31)
  const count = diff(next.slice(0,7)+'-01',first)
  return Array.from({length:count},(_,i)=>addDays(first,i))
}
function payroll(ctx:Ctx,p:any) {
  const {b} = ctx
  const days = businessDays(p.month)
  const person = userRecord(b,p.staffId)
  const entries = b.attendance.filter((x:any)=>x.staffId===p.staffId)
  const lines = []
  // Use a common denominator for half-day rates and all possible divisors.
  // Never add a sequence of individually rounded daily amounts to the ledger.
  const denominator=2n*Array.from({length:31},(_,i)=>BigInt(i+1)).reduce((a,v)=>a*v,1n)
  let total = 0n, units = 0, unmarked = 0
  for (const day of days) {
    const shift = shiftOn(b,p.staffId,day)
    if (!shift || shift.joined>day || (shift.left && day>shift.left)) continue
    const rec = entries.find((x:any)=>x.day===day)
    const status = rec?.status || 'Unmarked'
    if (!rec?.status) unmarked++
    const divisor = shift.basis==='Daily'?1:shift.divisor||days.length
    const value = shift.rate * unit(status)/divisor
    lines.push({day,status,units:unit(status),rate:shift.rate,divisor,amount:Math.round(value)})
    total += BigInt(shift.rate)*BigInt(2*unit(status))*(denominator/BigInt(2*divisor)); units += unit(status)
  }
  assert(lines.length,'Set an effective shift and pay rate for this period.')
  const unresolved = b.punches.filter((x:any)=>x.staffId===p.staffId && x.day.startsWith(p.month) && (!x.outTime || (x.outDay!==x.day && !x.reviewed))).length
  const additions = cash(p.additions), deductions = cash(p.deductions), commission = cash(p.commission)
  const rounding = p.rounding==='Rupee'?'Rupee':'Paise', scale = rounding==='Rupee'?100:1
  const adjusted=total+BigInt(additions+commission-deductions)*denominator
  assert(adjusted>=0n,'Deductions exceed pay.')
  const rounded=(n:bigint,unit:number)=>Number((n+denominator*BigInt(unit)/2n)/(denominator*BigInt(unit)))*unit
  return {staffId:p.staffId,name:person.name,month:p.month,lines,units,unmarked,unresolved,base:rounded(total,1),additions,deductions,commission,rounding,amount:rounded(adjusted,scale),note:clean(p.note,200)}
}
function punchCode(ctx:Ctx, offset=0) {
  const {b,now}=ctx
  b.punchSecret ||= randomBytes(32).toString('hex')
  const tick = Math.floor(Date.parse(now)/60000)+offset
  const code = createHmac('sha256',b.punchSecret).update(String(tick)).digest().readUInt32BE(0)%1000000
  return {code:String(code).padStart(6,'0'),seconds:60-new Date(now).getUTCSeconds()}
}
function staffWork(ctx:Ctx,op:string,p:any) {
  const {b,today,user,time,now} = ctx
  function unlocked(staffId:string,day:string) {
    assert(!b.payruns.some((r:any)=>r.staffId===staffId && r.month===day.slice(0,7) && !r.reopened),'This period is locked.',409)
  }
  function mark(staffId:string,day:string,status:string,reason:string) {
    unlocked(staffId,day)
    let row = b.attendance.find((r:any)=>r.staffId===staffId && r.day===day)
    if (!row) { row={id:id(),staffId,day,status:'',history:[]}; b.attendance.push(row) }
    row.history ||= []
    row.history.push({actor:user.name,at:now,from:row.status,to:status,reason})
    row.status=status
  }
  if (op==='punch') {
    requireAccess(ctx,'own.edit')
    const mode = b.settings.punchMode || 'open'
    if (mode!=='open') assert(ctx.qr==='staff','Scan the current staff QR first.',403)
    if (mode==='rotating') assert(p.code===punchCode(ctx).code,'Enter the current branch display code.',403)
    const open = b.punches.find((x:any)=>x.staffId===user.id && !x.outTime)
    const source = ctx.qr==='staff'?'Staff QR':'Account'
    if (p.out===true) {
      assert(open,'No open shift to close.',409)
      unlocked(user.id,open.day)
      Object.assign(open,{outDay:today,outTime:time,outAt:now,outSource:source})
    } else {
      assert(!open,'You are already clocked in.',409)
      unlocked(user.id,today)
      b.punches.push({id:id(),staffId:user.id,day:today,inTime:time,inAt:now,source})
      if (!b.attendance.some((x:any)=>x.staffId===user.id && x.day===today && x.status)) mark(user.id,today,'Present',source)
    }
    return {}
  }
  if (op==='code') { requireAccess(ctx,'payroll'); return punchCode(ctx) }
  if (op==='previewPay') { requireAccess(ctx,'payroll'); return payroll(ctx,p) }
  requireAccess(ctx,'payroll.edit')
  if (op==='punchMode') {
    assert(['open','qr','rotating'].includes(p.mode),'Unknown mode.')
    b.settings.punchMode=p.mode
    return {}
  }
  if (op==='mark') {
    const day = past(p.day,today)
    if (p.all) {
      let count=0
      for (const s of b.staff) if (s.active!==false && !b.attendance.some((r:any)=>r.staffId===s.id && r.day===day && r.status) && !b.payruns.some((r:any)=>r.staffId===s.id && r.month===day.slice(0,7) && !r.reopened)) {
        mark(s.id,day,'Present','Mark remaining present'); count++
      }
      return {count}
    }
    userRecord(b,p.staffId)
    assert(dayStates.includes(p.status) || p.status==='','Choose an attendance status.')
    mark(p.staffId,day,p.status,clean(p.reason,200,true))
    return {}
  }
  if (op==='reviewPunch') {
    const punch=b.punches.find((x:any)=>x.id===p.id)
    assert(punch,'Punch not found.',404)
    unlocked(punch.staffId,punch.day)
    const reason=clean(p.reason,200,true)
    if (!punch.outTime) {
      const day=past(p.day,today)
      assert(/^([01]\d|2[0-3]):[0-5]\d$/.test(p.time) && day+p.time>=punch.day+punch.inTime && day+p.time<=today+time,'Check the clock-out date and time.')
      Object.assign(punch,{outTime:p.time,outDay:day,outSource:'Correction'})
    }
    punch.reviewed={at:now,actor:user.name,reason}
    return {}
  }
  if (op==='shift') {
    userRecord(b,p.staffId)
    const joined=date(p.joined), effective=date(p.effective), left=p.left?date(p.left):''
    assert(!left || left>=joined,'Leaving date is before joining date.')
    assert(['Monthly','Daily'].includes(p.basis),'Choose a pay basis.')
    for (const k of ['start','end']) assert(/^([01]\d|2[0-3]):[0-5]\d$/.test(p[k]),'Use 24-hour times.')
    assert(!b.payruns.some((r:any)=>r.staffId===p.staffId && !r.reopened && r.month>=effective.slice(0,7)), 'Change the effective date to after the last locked month.')
    const x={staffId:p.staffId,joined,left,effective,basis:p.basis,start:p.start,end:p.end,off:clean(p.off,50),rate:cash(p.rate,true),divisor:integer(p.divisor||0,0,31),actor:user.name,at:now}
    const old=b.shifts.find((s:any)=>s.staffId===p.staffId && s.effective===effective)
    if (old) Object.assign(old,x); else b.shifts.push({id:id(),...x})
    return {}
  }
  if (op==='approve') {
    const summary=payroll(ctx,p)
    unlocked(p.staffId,p.month)
    assert(!summary.unmarked && !summary.unresolved,'Resolve unmarked days and open or overnight punches first.')
    assert(p.amount===summary.amount,'The preview changed. Review the statement again.',409)
    const record={id:id(),...summary,approved:now,reviewer:user.name}
    b.payruns.push(record)
    return {id:record.id}
  }
  const run=b.payruns.find((r:any)=>r.id===p.id)
  assert(run && !run.reopened && !run.expenseId,'Only a locked, unpaid statement can be changed.',409)
  if (op==='reopen') {
    run.reopened={at:now,reason:clean(p.reason,200,true),actor:user.name}
    return {}
  }
  assert(run.amount>0, 'Nothing to pay.')
  const expense={id:id(),category:'Salary',amount:run.amount,date:past(p.date,today),method:method(p.method),reference:clean(p.reference,120),note:run.name+' · '+run.month,runId:run.id,actor:user.name}
  assert(expense.date>=run.month+'-01','Payment predates the pay period.')
  b.expenses.push(expense)
  run.expenseId=expense.id; run.paid={date:expense.date,method:expense.method,reference:expense.reference}
  return {expenseId:expense.id}
}

// Restricted report projection: no phone, medical data, individual salary,
// staff credentials, notes, or upload handles cross the reporting boundary.
function report(ctx:Ctx,p:any) {
  requireAccess(ctx,'reports')
  if (p.export) requireAccess(ctx,'export')
  const from=date(p.from), to=date(p.to)
  assert(from<=to && diff(to,from)<3660,'Choose an ordered range shorter than ten years.')
  const allowed=ctx.user.role==='owner'?ctx.branches:[ctx.b]
  const selected=p.branch==='all'?allowed:allowed.filter((x:any)=>x.id===(p.branch||ctx.b.id))
  assert(selected.length && (p.branch!=='all' || ctx.user.role==='owner'),'Branch is not available.',403)
  const range=(d:string)=>d>=from && d<=to
  const rows:any[]=[]
  const summary:any={net:0,expenses:0,profit:0,joined:0,left:0,plans:0,value:0,retail:0,dues:0}
  const charts:any[]=[
    ['Daily collections','Net of reversals and refunds, by payment date.','money'],
    ['Payment methods','Net amount by the method actually used.','money'],
    ['Plans collected','Payments on memberships and PT, not the value sold.','money'],
    ['Shop sales','Net amount collected at the retail counter.','money'],
    ['Dues aging','Outstanding at the end date, grouped by days since billing.','money'],
    ['Class occupancy','Booked or attended seats / seats offered, excluding cancelled classes.','ratio'],
    ['Peak hours','Valid entries by local hour, including re-entry.','count'],
    ['Renewal rate','Expiring terms with a later same-type term sold by the end date / expiring terms.','ratio'],
    ['Trainer activity','Completed PT sessions by coach.','count'],
    ['Lead conversion','Joined leads / all leads created in the period.','ratio'],
    ['Expenses','Posted expenses by category.','money'],
    ['Plan sales','Value billed on the sale date.','money'],
    ['Member changes','Registrations and departures by effective date.','count']
  ].map(([title,help,format])=>({title,help,format,groups:[]}))
  const maps=charts.map(()=>new Map<string,any>())
  for (const b of selected) {
    function row(day:string,kind:string,ref:string,label:string,amount:number|null=null,method='',member='') {
      rows.push({branch:b.name,day,kind,ref,label,member,method,amount})
      return rows.length-1
    }
    function add(k:number,key:string,index:number,value=1,denominator=0) {
      const map=maps[k]
      if (!map.has(key)) map.set(key,{key,value:0,total:0,rows:[]})
      const group=map.get(key)
      group.value+=value; group.total+=denominator; group.rows.push(index)
    }
    const members=new Map<string,string>(b.members.map((x:any)=>[x.id,x.number]))
    const bills=new Map<string,any>(b.bills.map((x:any)=>[x.id,x]))
    const paid=new Map<string,number>()
    for (const r of b.payments) {
      if (r.date<=to) paid.set(r.billId,(paid.get(r.billId)||0)+r.amount)
      if (!range(r.date)) continue
      const bill=bills.get(r.billId)
      const i=row(r.date,r.kind,r.receipt,bill?.title||'Receipt',r.amount,r.method,members.get(r.memberId))
      summary.net+=r.amount; add(0,r.date,i,r.amount); add(1,r.method,i,r.amount)
      if (bill?.category==='Shop') {summary.retail+=r.amount; add(3,r.date,i,r.amount)}
      else add(2,bill?.title||'Other',i,r.amount)
    }
    for (const e of b.expenses) if (!e.removed && range(e.date)) {
      summary.expenses+=e.amount
      add(10,e.category,row(e.date,'expense',e.id,e.category,e.amount,e.method),e.amount)
    }
    for (const m of b.members) for (const [d,k] of [[m.joined,'joined'],[m.left,'left']]) if (range(d)) {
      summary[k]++; add(12,k,row(d,k,m.number,k,null,'',m.number))
    }
    for (const bill of b.bills) {
      if (bill.category!=='Shop' && range(bill.date)) {
        summary.plans++; summary.value+=bill.total
        add(11,bill.title,row(bill.date,'sale',bill.id,bill.title,bill.total,'',members.get(bill.memberId)),bill.total)
      }
      if (bill.date>to || (bill.void && (!bill.returnDate || bill.returnDate<=to))) continue
      const open=bill.total-(paid.get(bill.id)||0)
      if (open<=0) continue
      summary.dues+=open
      const age=diff(to,bill.date)
      add(4,age<=7?'0–7 days':age<=30?'8–30 days':age<=60?'31–60 days':'61+ days',row(bill.date,'due',bill.id,bill.title,open,'',members.get(bill.memberId)),open)
    }
    for (const c of b.classes) if (!c.cancelled && range(c.date||c.day)) {
      const used=b.reservations.filter((x:any)=>x.classId===c.id && ['booked','attended'].includes(x.status)).length
      add(5,c.name,row(c.date||c.day,'class',c.id,c.name+' · '+used+'/'+c.capacity),used,c.capacity)
    }
    for (const v of b.visits) if (!v.void && range(v.date)) add(6,v.time.slice(0,2)+':00',row(v.date,'visit',v.id,v.time,null,'',members.get(v.memberId)))
    const latest=new Map<string,string>()
    for (const t of b.terms) if (!t.cancelled && (t.sold||t.start)<=to) {
      const key=t.memberId+':'+t.type
      if (t.start>(latest.get(key)||'')) latest.set(key,t.start)
    }
    for (const t of b.terms) if (!t.cancelled && range(t.end)) {
      const renewed=Number((latest.get(t.memberId+':'+t.type)||'')>t.end)
      add(7,t.name,row(t.end,'expiry',t.id,t.name+(renewed?' · renewed':' · not renewed'),null,'',members.get(t.memberId)),renewed,1)
    }
    for (const a of b.appointments) if (a.status==='completed' && range(a.day||a.date)) {
      const coach=b.staff.find((s:any)=>s.id===a.trainerId)?.name||'Former coach'
      add(8,coach,row(a.day||a.date,'PT',a.id,coach,null,'',members.get(a.memberId)))
    }
    for (const l of b.leads) if (range(l.date)) add(9,l.source||'Other',row(l.date,'lead',l.id,l.status),Number(l.status==='joined'),1)
  }
  summary.profit=summary.net-summary.expenses
  charts.forEach((chart,i)=>{chart.groups=[...maps[i].values()].sort((a,c)=>a.key.localeCompare(c.key))})
  return {from,to,branches:selected.map((x:any)=>x.name),summary,rows,charts}
}

export function operationsAction(ctx:Ctx,action:string,p:any):any {
  if (!action.startsWith('operations.')) return
  const op=action.slice('operations.'.length), {b,today,user,now}=ctx
  if (op==='report') return report(ctx,p)
  if (['previewImport','import','rollback'].includes(op)) {
    requireAccess(ctx,'imports.edit')
    if (op!=='rollback') return loadHistory(ctx,p,op==='import')
    const job=b.imports.find((j:any)=>j.id===p.id)
    assert(job && !job.rolledBack,'Import is not available.',409)
    assert(job.hash===fingerprint(b,job.id),'A related record changed after import. Rollback is disabled.',409)
    job.rolledBack={actor:user.name,at:now,reason:clean(p.reason,150,true)}
    for (const key of ['payments','bills','terms','members']) b[key]=b[key].filter((r:any)=>r.importId!==job.id)
    return {}
  }
  if (['product','stock','sale','return'].includes(op)) return retail(ctx,op,p)
  if (['punch','code','previewPay','punchMode','mark','reviewPunch','shift','approve','reopen','pay'].includes(op)) return staffWork(ctx,op,p)
  if (op==='expense'||op==='removeExpense') {
    requireAccess(ctx,'expenses.edit')
    const e=b.expenses.find((x:any)=>x.id===p.id)
    if (p.id || op==='removeExpense') assert(e && !e.runId && !e.removed,'Linked salary expenses cannot be edited here.',409)
    if (op==='removeExpense') {e.removed={at:now,actor:user.name,reason:clean(p.reason,200,true)};return {}}
    const fields={category:clean(p.category,60,true),date:past(p.date,today),amount:cash(p.amount,true),method:method(p.method),note:clean(p.note,600),fileId:clean(p.fileId,120),actor:user.name}
    if (!e) b.expenses.push({id:id(),...fields})
    else {
      const {history,...old}=e
      Object.assign(e,fields,{history:[...(history||[]),{...old,changed:now}]})
    }
    return {}
  }
  assert(false,'Unknown operations action.',404)
}
