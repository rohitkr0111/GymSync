import { Children, cloneElement, useEffect, useState, useMemo } from 'react'
import { Clock3, Download, FileSpreadsheet, Minus, Plus, ShoppingBag, Upload } from 'lucide-react'
import { useApp, money, fmt, todayPlus, Drawer, Field, Empty, Badge, PageTitle, can, upload, fileUrl } from './ui'
import './operations.css'

type Row=Record<string,any>
const data=(el:HTMLFormElement)=>Object.fromEntries(new FormData(el).entries())
const sum=(rows:Row[])=>rows.reduce((n,r)=>n+r.amount,0)
const safe=(v:any)=>typeof v!=='string'?v:/^[\s\u0000-\u001f]*[=+@\-]/.test(v)?"'"+v:v
function download(bytes:BlobPart,name:string,type:string) {
  const a=document.createElement('a')
  a.href=URL.createObjectURL(new Blob([bytes],{type}))
  a.download=name; a.click(); setTimeout(()=>URL.revokeObjectURL(a.href),10000)
}
async function csv(rows:any[][],name:string) {
  const Papa=(await import('papaparse')).default
  download('\ufeff'+Papa.unparse(rows.map(r=>r.map(safe)),{escapeFormulae:true}),name+'.csv','text/csv;charset=utf-8')
}
function Input({label,name,value='',type='text',optional=false,...rest}:any) {
  return <Field label={label}><input name={name} type={type} defaultValue={value} required={!optional} {...rest}/></Field>
}
function Amount({label='Amount (₹)',name='amount',value,optional=false}:any) {
  return <Input label={label} name={name} type="number" value={value===undefined?'':value/100} min={optional?'0':'0.01'} step="0.01" inputMode="decimal" optional={optional}/>
}
function Method({value}:any) {
  return <Field label="Payment method"><select name="method" defaultValue={value}>{['Cash','UPI','Card','Bank'].map(x=><option key={x}>{x}</option>)}</select></Field>
}
function Editor({title,action,success,close,save,children,wide=false,danger=false}:any) {
  const {busy,notify}=useApp()
  const [loading,setLoading]=useState(false)
  return <Drawer title={title} wide={wide} onClose={close}><form className="ops stack" onSubmit={async e=>{
    e.preventDefault(); if(loading||busy)return
    setLoading(true)
    try {const result=await save(data(e.currentTarget)); if(result)close()}
    catch(err:any){notify(err.message||'Could not save. Please try again.',true)}
    finally{setLoading(false)}
  }}>
    <div className="form-grid">{children}</div>
    {success}
    <div className="actions"><button type="button" className="btn" onClick={close}>Cancel</button><button className={'btn '+(danger?'danger':'primary')} disabled={loading||busy}>{loading?'Saving…':action}</button></div>
  </form></Drawer>
}
function Reason({title,action,close,save,children}:any) {
  return <Editor title={title} action={action} close={close} save={save} danger>{children}<div className="full"><Input label="Reason for this change" name="reason" maxLength={150}/></div></Editor>
}
function Metrics({items}:{items:any[][]}) {
  return <div className="card ops-metrics">{items.map(([label,value,help])=><div key={label}><span>{label}</span><strong>{value}</strong>{help&&<small>{help}</small>}</div>)}</div>
}
function CompactTable({headers,children,empty}:any) {
  if (!children?.length) return <Empty title={empty||'No records yet'}/>
  return <div className="table-wrap ops-records"><table><thead><tr>{headers.map((x:string,i:number)=><th key={i} scope="col" className={['Amount','Amount (INR)','Rate'].includes(x)?'right':''}>{x}</th>)}</tr></thead><tbody>
    {Children.map(children,(row:any)=>cloneElement(row,{},Children.map(row.props.children,(cell:any,i:number)=>cell&&cloneElement(cell,{'data-label':headers[i],className:['Amount','Amount (INR)','Rate'].includes(headers[i])?'right':cell.props.className}))))}
  </tbody></table></div>
}
function useRange() {
  const {today}=useApp()
  const [range,set]=useState({from:today.slice(0,7)+'-01',to:today})
  function change(v:string) {
    const first=today.slice(0,7)+'-01', last=todayPlus(first,-1)
    if (v==='last') set({from:last.slice(0,7)+'-01',to:last})
    if (v==='month') set({from:first,to:today})
    if (v==='year') set({from:today.slice(0,4)+'-01-01',to:today})
    if (v==='today') set({from:today,to:today})
  }
  const controls=<><Field label="Period"><select value="" onChange={e=>change(e.target.value)}><option value="">Choose dates</option><option value="today">Today</option><option value="month">This month</option><option value="last">Last month</option><option value="year">This year</option></select></Field>
    <Field label="From"><input required type="date" value={range.from} onChange={e=>set({...range,from:e.target.value})}/></Field>
    <Field label="To"><input required type="date" min={range.from} value={range.to} onChange={e=>set({...range,to:e.target.value})}/></Field></>
  return {range,controls}
}

const columns:Record<string,string>={name:'Name',mobile:'Mobile',number:'Member ID',gender:'Gender',birth:'Date of birth',email:'Email',address:'Address',emergency:'Emergency phone',joined:'Joining date',plan:'Plan',start:'Start date',end:'End date',fee:'Fee',discount:'Discount',paid:'Paid amount',paymentDate:'Payment date',method:'Method',reference:'UTR',oldReceipt:'Old receipt',notes:'Notes'}
const aliases:Record<string,string>={name:'fullname|membername|client',mobile:'cell|phone|mobilenumber|phonenumber|contact|contactnumber',number:'id|membernumber|memberno',birth:'dob|birthday',reference:'reference|transactionid',method:'mode|paymentmethod',paid:'paid|amountpaid',plan:'planname|membership',oldReceipt:'receipt|receiptnumber'}
const sample=[Object.values(columns),['Isha Verma','9876500047','OLD-71','','','','','','21/08/2026','Half-yearly','21/08/2026','','5000','0','3000','21/08/2026','UPI','SAMPLE-UTR','A-91',''],['Isha Verma','9876500047','OLD-71','','','','','','21/08/2026','Half-yearly','21/08/2026','','5000','0','1000','10/09/2026','Cash','','A-97','']]
function Imports() {
  const {b,user,run,busy,notify}=useApp()
  const [file,setFile]=useState<any>(), [sheet,setSheet]=useState(0), [map,setMap]=useState<Row>({}), [review,setReview]=useState<any>(), [page,setPage]=useState(0)
  const [loading,setLoading]=useState(''), [fix,setFix]=useState<number>(), [edits,setEdits]=useState<Row>({}), [confirm,setConfirm]=useState(false), [undo,setUndo]=useState<any>()
  const canEdit=can(user,'imports.edit')
  const rows=file?.sheets[sheet]?.rows||[], headers=rows[0]||[]
  const records=useMemo(()=>rows.slice(1).map((r:any[],i:number)=>({...Object.fromEntries(Object.keys(columns).map(k=>[k,String(r[map[k]]??'').trim()])),...edits[i]})),[rows,map,edits])
  function selectSheet(f:any,n:number) {
    const hd=f.sheets[n].rows[0].map((x:any)=>String(x||'').toLowerCase().replace(/[^a-z0-9]/g,''))
    setSheet(n);setReview(null);setPage(0);setEdits({})
    setMap(Object.fromEntries(Object.entries(columns).map(([k,label])=>[k,hd.findIndex((x:string)=>x && [label.toLowerCase().replaceAll(' ',''),k.toLowerCase(),...(aliases[k]||'').split('|')].includes(x))])))
  }
  async function read(file:File) {
    setLoading('Reading spreadsheet…')
    try {
      if (file.size>12*1024*1024) throw Error('Files must be 12 MB or smaller.')
      const sheets:any[]=[]
      if (/\.csv$/i.test(file.name)) {
        const Papa=(await import('papaparse')).default
        const parsed=Papa.parse(await file.text(),{skipEmptyLines:'greedy'})
        if(parsed.errors.length)throw Error(parsed.errors[0].message)
        sheets.push({name:'CSV',rows:parsed.data})
      } else if (/\.xlsx$/i.test(file.name)) {
        const Excel=(await import('exceljs')).default
        const wb=new Excel.Workbook()
        await wb.xlsx.load(await file.arrayBuffer())
        wb.eachSheet(ws=>{
          if(ws.state!=='visible'||!ws.rowCount)return
          if(ws.columnCount>200||ws.rowCount>5001) throw Error('Use up to 5,000 rows and 200 columns per sheet.')
          const rows:any[]=[]
          ws.eachRow(r=>{
            const line:any[]=[]
            r.eachCell((cell,i)=>{
              if(cell.formula)throw Error('Replace formulas with their values before uploading.')
              line[i-1]=cell.value instanceof Date?cell.value.toISOString().slice(0,10):cell.text
            })
            rows.push(line)
          })
          sheets.push({name:ws.name,rows})
        })
      } else throw Error('Open older .xls files in Excel and save as .xlsx first.')
      if(!sheets.length || sheets.some(x=>x.rows.length<2||x.rows.length>5001||x.rows[0].length>200))throw Error('Use a header row and 1–5,000 data rows on each sheet.')
      const f={name:file.name,sheets}
      setFile(f);selectSheet(f,0)
    }catch(e:any){notify(e.message||'Could not open that file.',true)}
    finally {setLoading('')}
  }
  async function process(commit:boolean) {
    setLoading(commit?'Importing validated rows…':'Checking identities, terms and payments…')
    try {
      const r=await run(commit?'operations.import':'operations.previewImport',{rows:records,signature:review?.signature,filename:file.name},commit?'History imported':undefined)
      if (!r) return false
      if (commit) {setFile(null);setReview(null)} else {setPage(0);setReview(r)}
      return true
    } finally {setLoading('')}
  }
  const rejected = review?.rows.map((x:any,i:number)=>[i+2,x.reason,...Object.keys(columns).map(k=>records[i][k])]).filter((_:any,i:number)=>review.rows[i].status==='Rejected')
  return <>
    <PageTitle title="Import members" subtitle="Bring in past memberships and installments without changing today’s sales."><button className="btn" onClick={()=>csv(sample,'member-history')}><Download size={17}/>Sample CSV</button></PageTitle>
    <section className="card pad stack">
      <div className="between"><div><h2>{file?.name||'Choose your spreadsheet'}</h2><p className="muted">{file?records.length+' rows · '+headers.length+' columns':'CSV or XLSX · up to 5,000 rows · 12 MB maximum'}</p></div>
      {canEdit&&<label className="btn ops-file"><Upload size={17}/>{file?'Replace file':'Choose file'}<input type="file" accept=".csv,.xlsx" disabled={busy||!!loading} onChange={e=>{const f=e.target.files?.[0];if(f)read(f);e.target.value=''}}/></label>}</div>
      {!file&&<p className="muted">Only name and mobile are required. Use DD/MM/YYYY and the exact branch plan name. Repeat a term’s dates for each installment and include its actual payment date. Save older .xls files as .xlsx first.</p>}
      {loading&&<div role="status">{loading}<progress aria-label={loading}/></div>}
      {file&&<>
        <Field label="Sheet"><select value={sheet} onChange={e=>selectSheet(file,+e.target.value)}>{file.sheets.map((s:any,i:number)=><option value={i} key={i}>{s.name}</option>)}</select></Field>
        <details open={!review}><summary>Map columns · name and mobile required</summary><div className="ops-map">{Object.entries(columns).map(([k,label])=><Field key={k} label={label+(['name','mobile'].includes(k)?' *':'')}><select value={map[k]} onChange={e=>{setMap({...map,[k]:+e.target.value});setReview(null);setEdits({})}}><option value="-1">Not in file</option>{Array.from(headers).map((h:any,i)=><option key={i} value={i}>{h||'Column '+(i+1)}</option>)}</select><small>{records[0]?.[k]||'—'}</small></Field>)}</div></details>
        <div className="between"><small className="muted">Preview before saving. Historical contacts start opted out of reminders.</small><button className="btn primary" disabled={busy||!!loading||map.name<0||map.mobile<0} onClick={()=>process(false)}>Preview {records.length} rows</button></div>
      </>}
    </section>
    {review&&<section className="card pad stack">
      <h2>Review rows</h2><div className="row">{Object.entries(review.counts).map(([k,n]:any)=><Badge key={k} tone={k==='rejected'&&n?'bad':'neutral'}>{n} {k}</Badge>)}</div>
      <CompactTable headers={['Row','Name','Mobile','Plan','Status','Details','']}>{review.rows.slice(page*20,page*20+20).map((x:any,j:number)=>{
        const i=j+page*20,r=records[i]
        return <tr key={i}><td>{i+2}</td><td>{r.name}</td><td>{r.mobile}</td><td>{r.plan}</td><td><Badge tone={x.status==='Rejected'?'bad':'info'}>{x.status}</Badge></td><td>{x.reason}</td><td><button className="link" onClick={()=>setFix(i)}>Edit</button></td></tr>
      })}</CompactTable>
      <div className="between"><div className="row"><button className="btn small" disabled={!page} onClick={()=>setPage(page-1)}>Previous</button><span>{page+1} / {Math.ceil(records.length/20)}</span><button className="btn small" disabled={(page+1)*20>=records.length} onClick={()=>setPage(page+1)}>Next</button></div>
      {rejected?.length?<button className="btn" onClick={()=>csv([['Row','Error',...Object.values(columns)],...rejected],'rejected-rows')}>Download errors</button>:<button className="btn primary" disabled={busy||review.counts.skipped===records.length} onClick={()=>setConfirm(true)}>Import history</button>}</div>
    </section>}
    <section className="card pad stack"><h2>Import history</h2><CompactTable headers={['Imported','File','By','Members','Terms','Payments','Status']} empty="No imports yet">{[...b.imports].reverse().map((j:any)=><tr key={j.id}><td>{fmt(j.date)}</td><td>{j.filename}</td><td>{j.actor}</td><td>{j.added}</td><td>{j.terms}</td><td>{j.payments}</td><td>{j.rolledBack?'Rolled back':canEdit?<button className="link" onClick={()=>setUndo(j)}>Roll back</button>:'Complete'}</td></tr>)}</CompactTable></section>
    {fix!==undefined&&<Editor title={'Edit row '+(fix+2)} action="Correct row" close={()=>setFix(undefined)} save={(p:any)=>{setEdits({...edits,[fix]:p});setReview(null);return true}}>{Object.entries(columns).map(([k,label])=><Input key={k} label={label} name={k} value={records[fix][k]} optional={!['name','mobile'].includes(k)}/>)}</Editor>}
    {confirm&&<Editor title="Import this history?" action="Confirm import" close={()=>setConfirm(false)} save={()=>process(true)}><p className="full">{review.counts.added} new members, {review.counts.terms} terms and {review.counts.payments} historical payments. Rollback is only available before these records change.</p></Editor>}
    {undo&&<Reason title={'Roll back '+undo.filename+'?'} action="Roll back" close={()=>setUndo(null)} save={(p:any)=>run('operations.rollback',{...p,id:undo.id},'Import rolled back')}><p className="full">Remove records created by this import only. Updated records block rollback.</p></Reason>}
  </>
}

function Shop() {
  const {b,user,run,openReceipt,busy}=useApp()
  const [modal,set]=useState<Row>(), [cart,setCart]=useState<Record<string,number>>({}), [q,search]=useState(''), [discount,setDiscount]=useState(''), [tab,view]=useState('Counter')
  const edit=can(user,'shop.edit'), close=()=>set(undefined)
  const items=b.products.filter((x:any)=>cart[x.id]>0).map((x:any)=>({...x,productId:x.id,quantity:cart[x.id]}))
  const subtotal=items.reduce((n:number,r:any)=>n+r.quantity*r.price,0)
  const net=subtotal-Math.round(Number(discount||0)*100),tax=Math.round(net*(b.tax||0)/100)
  const product=(id:string)=>b.products.find((p:any)=>p.id===id)
  const line=(x:any,n:number)=>setCart({...cart,[x.id]:Math.min(x.stock,Math.max(0,n))})
  const act=(op:string,p:any,msg:string)=>run('operations.'+op,p,msg)
  const sale=(e:any)=>{e.preventDefault();set({type:'confirm',...data(e.currentTarget)})}
  const select=(x:any)=>set({type:'product',...x})
  return <>
    <PageTitle title="Shop" subtitle="Sell products and track stock at this branch.">{edit&&<button className="btn primary" onClick={()=>select({})}><Plus size={17}/>New product</button>}</PageTitle>
    <div className="tabs">{['Counter','Stock history','Sales & returns'].map(t=><button key={t} className={tab===t?'active':''} onClick={()=>view(t)}>{t}</button>)}</div>
    {tab==='Counter'&&<div className="ops-counter">
      <section className="card pad stack"><div className="between"><h2>Products</h2><Badge tone="warn">{b.products.filter((x:any)=>x.stock<=x.low).length} low stock</Badge></div>
        <input type="search" placeholder="Search name, SKU or category" aria-label="Search products" value={q} onChange={e=>search(e.target.value)}/>
        {!b.products.length?<Empty title="Your catalogue is empty" text="Add a product to start selling."/>:null}
        {b.products.filter((x:any)=>[x.name,x.category,x.sku].join(' ').toLowerCase().includes(q.toLowerCase())).map((x:any)=><div className="ops-line" key={x.id}><div><b>{x.name}</b><small>{x.sku} · {x.category}</small><div className="row"><Badge tone={x.stock<=x.low?'warn':'good'}>{x.stock} in stock</Badge>{edit&&<><button className="link" onClick={()=>select(x)}>Edit</button><button className="link" onClick={()=>set({...x,type:'stock'})}>Adjust</button></>}</div></div>
          <div className="ops-end"><strong>{money(x.price)}</strong>{edit&&<button className="btn small" disabled={(cart[x.id]||0)>=x.stock} onClick={()=>line(x,(cart[x.id]||0)+1)}><Plus size={15}/>Add</button>}</div></div>)}
      </section>
      {edit&&<form className="card pad stack" onSubmit={sale}><div className="between"><h2>Current sale</h2><ShoppingBag size={20}/></div>
        {!items.length&&<p className="muted">Add products from the catalogue.</p>}
        {items.map((x:any)=><div className="ops-line" key={x.id}><div><b>{x.name}</b><small>{money(x.price*x.quantity)}</small></div><div className="row"><button className="btn small" type="button" aria-label={'Remove one '+x.name} onClick={()=>line(x,x.quantity-1)}><Minus size={15}/></button>{x.quantity}<button className="btn small" type="button" disabled={x.quantity>=x.stock} aria-label={'Add one '+x.name} onClick={()=>line(x,x.quantity+1)}><Plus size={15}/></button></div></div>)}
        <Field label="Customer"><select name="memberId"><option value="">Walk-in</option>{b.members.map((m:any)=><option key={m.id} value={m.id}>{m.name} · {m.number}</option>)}</select></Field>
        <Method/><Input name="reference" label="Payment reference (optional)" optional maxLength={100}/>
        {can(user,'billing.edit')&&<Field label="Approved discount (₹)"><input name="discount" type="number" step=".01" min="0" max={subtotal/100} placeholder="0.00" value={discount} onChange={e=>setDiscount(e.target.value)}/></Field>}
        <div className="between muted"><span>Subtotal</span>{money(subtotal)}</div>
        {tax>0&&<div className="between muted"><span>Tax · {b.tax}%</span>{money(tax)}</div>}
        <div className="between"><strong>Total</strong><h2>{money(net+tax)}</h2></div>
        <button className="btn primary" disabled={!items.length||net<=0||busy}>Review sale</button>
      </form>}
    </div>}
    {tab==='Stock history'&&<section className="card pad"><CompactTable headers={['Date','Product','Change','On hand','Reason','By']} empty="No stock changes">{[...b.stock].reverse().map((r:any)=><tr key={r.id}><td>{fmt(r.date)}</td><td>{product(r.productId)?.name}</td><td>{r.quantity>0?'+':''}{r.quantity}</td><td>{r.after}</td><td>{r.reason}</td><td>{r.actor}</td></tr>)}</CompactTable></section>}
    {tab==='Sales & returns'&&<section className="card pad"><CompactTable headers={['Date','Sale','Amount','Receipt','']} empty="No sales yet">{b.bills.filter((x:any)=>x.category==='Shop').reverse().map((x:any)=>{
      const r=b.payments.find((y:any)=>y.billId===x.id&&y.kind==='payment')
      return <tr key={x.id}><td>{fmt(x.date)}</td><td>{x.title}</td><td>{money(x.total)}</td><td>{r&&<button className="link" onClick={()=>openReceipt(r.id)}>{r.receipt}</button>}</td><td>{x.returned?'Returned':edit&&can(user,'reverse')&&<button className="link" onClick={()=>set({type:'return',...x})}>Return order</button>}</td></tr>
    })}</CompactTable></section>}
    {modal?.type==='product'&&<Editor title={modal.id?'Edit product':'New product'} close={close} action="Save product" save={(p:any)=>act('product',{...p,id:modal.id},'Product saved')}>
      <Input name="name" label="Product name" value={modal.name}/><Input name="sku" label="SKU" value={modal.sku}/><Input name="category" label="Category" value={modal.category}/><Amount name="price" label="Selling price (₹)" value={modal.price}/><Amount name="cost" label="Cost price (₹)" value={modal.cost} optional/>
      {!modal.id&&<Input name="stock" label="Opening stock" type="number" min="0" value={0}/>}<Input name="low" label="Low-stock level" type="number" min="0" value={modal.low??3}/>
    </Editor>}
    {modal?.type==='stock'&&<Editor title={'Adjust '+modal.name} action="Post adjustment" close={close} save={(p:any)=>act('stock',{...p,id:modal.id},'Stock adjusted')}><p className="full">{modal.stock} on hand. Enter a positive quantity for a delivery or a negative quantity for a reduction.</p><Input name="quantity" type="number" min={-modal.stock} label="Quantity change"/><Input name="reason" label="Reason"/></Editor>}
    {modal?.type==='confirm'&&<Editor title="Confirm payment" action={'Collect '+money(net+tax)} close={close} save={async()=>{
    const r=await act('sale',{...modal,items:items.map(({productId,quantity,price}:any)=>({productId,quantity,price})),quotedTotal:net+tax},'Sale recorded')
      if(r){setDiscount('');setCart({});openReceipt(r.paymentId)} return r
    }}><p className="full">Confirm that {money(net+tax)} was received by {modal.method}. This records payment and deducts stock.</p>{items.map((x:any)=><div className="between full" key={x.id}><span>{x.quantity} × {x.name}</span><strong>{money(x.price*x.quantity)}</strong></div>)}</Editor>}
    {modal?.type==='return'&&<Reason title="Return entire order?" action={'Record refund of '+money(modal.total)} close={close} save={(p:any)=>act('return',{billId:modal.id,...p,restock:p.restock==='on'},'Refund recorded')}><p className="full">Refund the customer separately, then record it here. The original receipt stays in history.</p><label className="full"><input name="restock" type="checkbox" defaultChecked/> Return items to stock</label></Reason>}
  </>
}

function Expenses() {
  const {b,today,user,run,notify}=useApp()
  const {range,controls}=useRange()
  const [edit,set]=useState<Row>(),close=()=>set(undefined)
  const rows=b.expenses.filter((e:any)=>!e.removed&&e.date>=range.from&&e.date<=range.to).sort((a:any,c:any)=>c.date.localeCompare(a.date))
  const categories=Array.from(new Set<string>(rows.map((r:any)=>r.category)))
  const writable=can(user,'expenses.edit')
  return <>
    <PageTitle title="Expenses" subtitle="Branch costs, including salary payments.">{writable&&<button className="btn primary" onClick={()=>set({})}><Plus size={17}/>New expense</button>}</PageTitle>
    <div className="card pad ops-filters">{controls}</div>
    {range.from>range.to?<p role="alert">Start date must not follow the end date.</p>:<>
      <div className="card pad stack"><div className="between"><h2>{money(sum(rows))}</h2><span className="muted">{rows.length} expenses</span></div>
        <div className="row">{categories.map(k=><Badge key={k} tone="neutral">{k} · {money(sum(rows.filter((x:any)=>x.category===k)))}</Badge>)}</div>
        <CompactTable headers={['Date','Category','Note','Method','Amount','']} empty="No expenses in this period">{rows.map((e:any)=><tr key={e.id}><td>{fmt(e.date)}</td><td>{e.category}</td><td>{e.note} {e.fileId&&<a className="link" href={fileUrl(e.fileId)} target="_blank" rel="noreferrer">Attachment</a>}</td><td>{e.method}</td><td className="right">{money(e.amount)}</td><td>{e.runId?<Badge tone="info">Payroll</Badge>:writable&&<div className="row"><button className="link" onClick={()=>set(e)}>Edit</button><button className="link" onClick={()=>set({...e,remove:true})}>Remove</button></div>}</td></tr>)}</CompactTable>
      </div></>}
    {edit&&!edit.remove&&<Editor title={edit.id?'Edit expense':'New expense'} action="Save expense" close={close} save={async(p:any)=>{
      const fileId=p.file?.size?await upload(p.file):edit.fileId
      if(p.file?.size&&!fileId){notify('The attachment was not uploaded.',true);return false}
      delete p.file;return run('operations.expense',{...p,id:edit.id,fileId},'Expense saved')
    }}><Input label="Category" name="category" list="ops-categories" value={edit.category}/><datalist id="ops-categories">{['Rent','Salary','Electricity','Marketing','Cleaning','Equipment repair',...categories].map((s,i)=><option key={i}>{s}</option>)}</datalist>
      <Amount value={edit.amount}/><Method value={edit.method}/><Input label="Date" type="date" max={today} name="date" value={edit.date||today}/>
      <div className="full"><Input label="Note (optional)" name="note" value={edit.note} optional maxLength={600}/></div>
      <div className="full"><Field label={edit.fileId?'Replace attachment':'Supporting file (optional)'}><input type="file" name="file" accept="image/jpeg,image/png,application/pdf"/></Field></div>
    </Editor>}
    {edit?.remove&&<Reason title="Remove expense?" action="Remove expense" close={close} save={(p:any)=>run('operations.removeExpense',{...p,id:edit.id},'Expense removed')}><p className="full">{edit.category} · {money(edit.amount)} · {fmt(edit.date)}. It will be excluded from reports.</p></Reason>}
  </>
}

const fields:any[]=[['net','Net collections'],['expenses','Expenses'],['profit','Cash-basis profit'],['retail','Shop collections'],['value','Value of plans sold'],['plans','Plans sold',true],['joined','Members joined',true],['left','Members left',true],['dues','Dues at end date']]
const rowHeaders=['Date','Branch','Type','Reference','Description','Member no.','Method','Amount (INR)']
const rowValues=(r:Row)=>[r.day,r.branch,r.kind,r.ref,r.label,r.member,r.method,r.amount===null?'':r.amount/100]
async function exportReport(r:any) {
  const Excel=(await import('exceljs')).default, wb=new Excel.Workbook()
  const addSheet=(name:string,headers:string[],rows:any[][],monetary:number[])=>{
    const ws=wb.addWorksheet(name,{views:[{state:'frozen',ySplit:1}]})
    ws.addRow(headers)
    rows.forEach(row=>ws.addRow(row.map(safe)))
    ws.columns.forEach((col,i)=>{col.width=Math.max(16,Math.min(50,3+Math.max(headers[i].length,...rows.slice(0,200).map(r=>String(r[i]??'').length))))})
    ws.getRow(1).eachCell(c=>{c.fill={type:'pattern',pattern:'solid',fgColor:{argb:'FF102134'}};c.font={bold:true,color:{argb:'FFFFFFFF'}}})
    ws.getRow(1).height=23
    monetary.forEach(i=>{ws.getColumn(i).numFmt='"₹"#,##0.00;[Red]("₹"#,##0.00);"-"'})
    ws.autoFilter={from:{row:1,column:1},to:{row:1,column:headers.length}}
    return ws
  }
  const summary=addSheet('Summary',['Metric','Value','Basis'],[['Branch',r.branches.join(', '),''],['From',r.from,''],['To',r.to,''],...fields.map(([k,label,count])=>[label,r.summary[k]/(count?1:100),count?'Count':'INR'])],[])
  fields.forEach(([, ,count],i)=>{if(!count) summary.getCell('B'+(i+5)).numFmt='"₹"#,##0.00;[Red]("₹"#,##0.00);"-"'})
  addSheet('Detail',rowHeaders,r.rows.map(rowValues),[8])
  addSheet('Breakdowns',['Breakdown','Group','Value','Unit','Denominator'],r.charts.flatMap((c:any)=>c.groups.map((g:any)=>[c.title,g.key,g.value/(c.format==='money'?100:1),c.format==='money'?'INR':c.format,g.total||''])),[])
  download(await wb.xlsx.writeBuffer(),'gymsync-'+r.from+'-'+r.to+'.xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
}
function ReportRows({rows}:any) {
  const [count,set]=useState(50)
  return <><CompactTable headers={rowHeaders} empty="No matching rows">{rows.slice(0,count).map((r:Row,i:number)=><tr key={i}>{rowValues(r).map((v:any,j)=><td key={j} className={j===7?'right':''}>{j===7?(v===''?'—':money(r.amount)):j===0?fmt(v):v}</td>)}</tr>)}</CompactTable>{rows.length>count&&<button className="btn" onClick={()=>set(count+50)}>Show more</button>}</>
}
function Reports() {
  const {b,user,branches,run,busy,notify}=useApp()
  const {range,controls}=useRange()
  const [branch,select]=useState(b.id), [report,set]=useState<Row>(), [detail,show]=useState<Row>(), [exporting,wait]=useState(false)
  const query={...range,branch}
  async function read() {const result=await run('operations.report',query); if(result)set({...result,query})}
  useEffect(()=>{read()},[b.id])
  const changed=JSON.stringify(query)!==JSON.stringify(report?.query)
  const write=async()=>{wait(true);try{const r=await run('operations.report',{...query,export:true});if(r){set({...r,query});await exportReport(r)}}catch(e:any){notify('Could not export: '+e.message,true)}finally{wait(false)}}
  return <>
    <PageTitle title="Reports" subtitle="Cash basis · confirmed payments less reversals, refunds and expenses.">{can(user,'export')&&<button className="btn" onClick={write} disabled={busy||changed||exporting}><FileSpreadsheet size={17}/>{exporting?'Preparing…':'Export Excel'}</button>}</PageTitle>
    <form className="card pad ops-filters" onSubmit={e=>{e.preventDefault();read()}}>{controls}
      {user.role==='owner'&&branches.length>1&&<Field label="Branch"><select value={branch} onChange={e=>select(e.target.value)}><option value="all">All branches</option>{branches.map((x:any)=><option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>}
      <button className="btn primary" disabled={busy}>{changed?'Apply dates':'Refresh'}</button>
    </form>
    {report&&<><div className="between"><span>{report.branches.join(', ')} · {fmt(report.from)} – {fmt(report.to)}</span><button className="link" onClick={()=>show({title:'All underlying records',rows:report.rows})}>View {report.rows.length} records</button></div>
      <Metrics items={fields.slice(0,3).map(([k,label])=>[label,money(report.summary[k])])}/>
      <div className="ops-secondary">{fields.slice(3).map(([k,label,count])=><div key={k}><span>{label}</span><b>{count?report.summary[k]:money(report.summary[k])}</b></div>)}</div>
      <div className="card pad stack"><h2>Breakdowns</h2>
        {report.charts.map((chart:any,i:number)=>{
          const value=(g:any)=>chart.format==='ratio'?(g.total?g.value/g.total:0):g.value
          const max=Math.max(1,...chart.groups.map((g:any)=>Math.abs(value(g))))
          return <details key={chart.title} open={i<2} className="ops-analysis"><summary>{chart.title}</summary><p className="muted">{chart.help}</p>
            {chart.groups.length===0&&<small>No activity during this period.</small>}
            {chart.groups.map((g:any)=><button className="ops-bar" key={g.key} onClick={()=>show({title:chart.title+' · '+g.key,rows:g.rows.map((index:number)=>report.rows[index])})}>
              <span>{g.key}</span><span className="ops-bar-track"><i style={{width:Math.abs(value(g))/max*100+'%',background:g.value<0?'var(--danger)':undefined}}/></span><strong>{chart.format==='money'?money(g.value):chart.format==='ratio'?g.value+' / '+g.total+' · '+Math.round(value(g)*100)+'%':g.value}</strong>
            </button>)}
          </details>
        })}
      </div></>}
    {detail&&<Drawer wide title={detail.title} onClose={()=>show(undefined)}><ReportRows rows={detail.rows}/></Drawer>}
  </>
}

function Punch() {
  const {b,user,busy,run,qr}=useApp()
  const [code,set]=useState('')
  const open=b.punches.find((x:any)=>x.staffId===user.id&&!x.outTime)
  const mode=b.settings.punchMode||'open',needsQR=mode!=='open'&&qr!=='staff'
  if(!can(user,'own'))return null
  return <form className="card pad ops-punch" onSubmit={async e=>{e.preventDefault();if(await run('operations.punch',{out:!!open,code},open?'Clocked out':'Clocked in'))set('')}}>
    <div className="row"><Clock3 size={21}/><div><strong>{open?'On shift since '+open.inTime:'My attendance'}</strong><small>{open?fmt(open.day):b.name+' · '+user.name}</small></div></div>
    {needsQR?<p className="muted">Scan the staff QR at this branch to clock {open?'out':'in'}.</p>:can(user,'own.edit')&&<div className="row">{mode==='rotating'&&<Field label="Branch display code"><input pattern="[0-9]{6}" value={code} onChange={e=>set(e.target.value)} inputMode="numeric" maxLength={6} required/></Field>}<button className="btn primary" disabled={busy}>Clock {open?'out':'in'}</button></div>}
  </form>
}
const states=['Present','Half day','Absent','Leave','Week off']
function Attendance() {
  const {b,today,user,busy,run,notify}=useApp()
  const [day,choose]=useState(today), [modal,set]=useState<Row>(), [display,setDisplay]=useState<Row>()
  const close=()=>set(undefined)
  const edit=can(user,'payroll.edit'),manage=can(user,'payroll')
  const people=b.staff.filter((s:any)=>s.active!==false&&(manage||s.id===user.id))
  const entry=(s:any)=>b.attendance.find((x:any)=>x.day===day&&x.staffId===s.id)
  const status=(s:any)=>entry(s)?.status||'Unmarked'
  const punches=(s:any)=>b.punches.filter((p:any)=>p.staffId===s.id&&p.day===day)
  const count=(label:string)=>people.filter((s:any)=>status(s)===label).length
  const refresh=async()=>{const r=await run('operations.code',{});if(r)setDisplay({...r,end:Date.now()+r.seconds*1000})}
  useEffect(()=>{
    if(!display)return
    const timeout=setTimeout(()=>{setDisplay(undefined);refresh()},Math.max(100,display.end-Date.now()+100))
    return ()=>clearTimeout(timeout)
  },[display?.end])
  return <><Punch/>
    {manage&&<details className="card pad"><summary>Clock-in rules</summary><p className="muted">A static QR can be photographed. For stronger presence checks, require a code from the branch display; it changes every minute.</p>
      <div className="row"><Field label="Allowed clock-in method"><select disabled={!edit||busy} value={b.settings.punchMode||'open'} onChange={e=>{setDisplay(undefined);run('operations.punchMode',{mode:e.target.value},'Clock-in rule saved')}}><option value="open">Account or staff QR</option><option value="qr">Staff QR only</option><option value="rotating">Staff QR + display code</option></select></Field>
        {b.settings.punchMode==='rotating'&&<button className="btn" onClick={display?()=>setDisplay(undefined):refresh}>{display?'Hide display':'Show display code'}</button>}</div>
      {display&&<div className="ops-code"><small>{b.name} · changes every minute</small>{display.code}</div>}
    </details>}
    <section className="card pad stack"><div className="between"><Field label="Register date"><input type="date" value={day} max={today} onChange={e=>choose(e.target.value)}/></Field>
      {edit&&<button className="btn" disabled={busy||!day||!count('Unmarked')||day>today} onClick={async()=>{const r=await run('operations.mark',{all:true,day});if(r)notify(r.count+' marked present')}}>Mark remaining present</button>}</div>
      <div className="row">{[...states,'Unmarked'].map(s=><Badge key={s} tone={s==='Present'?'good':s==='Unmarked'?'warn':'neutral'}>{s} · {count(s)}</Badge>)}</div>
      <small className="muted">Week off is paid. Leave is unpaid. {edit?'Select a marked status again to clear it.':''}</small>
      {people.map((s:any)=><div className="ops-register" key={s.id}>
        <div className="between"><div><strong>{s.name}</strong><small>{s.role} · {status(s)}</small></div><div className="row">{punches(s).map((p:any)=><div key={p.id}>
          {p.inTime} – {p.outTime||'Open'} {p.outDay&&p.outDay!==day?' · overnight':''}
          {edit&&(!p.outTime||p.outDay!==p.day&&!p.reviewed)&&<button className="link" onClick={()=>set({punch:p})}>Review</button>}</div>)}</div></div>
        {edit&&<div className="ops-choice">{states.map(v=><button className="btn small" aria-pressed={status(s)===v} key={v} onClick={()=>set({staff:s,status:status(s)===v?'':v})}>{v}</button>)}</div>}
        {entry(s)?.history?.length>0&&<details><summary>Change history</summary>{entry(s).history.map((h:any,i:number)=><small key={i}>{h.from||'Unmarked'} → {h.to||'Unmarked'} · {h.actor} · {h.reason}</small>)}</details>}
      </div>)}
    </section>
    {modal?.staff&&<Editor title={modal.staff.name+' · '+(modal.status||'Unmarked')} action="Save status" close={close} save={(p:any)=>run('operations.mark',{...p,staffId:modal.staff.id,status:modal.status,day},'Register updated')}><div className="full"><Input label="Reason" name="reason" value={status(modal.staff)==='Unmarked'?'Daily register':''}/></div></Editor>}
    {modal?.punch&&<Editor title="Review punch" action="Resolve" close={close} save={(p:any)=>run('operations.reviewPunch',{...p,id:modal.punch.id},'Punch reviewed')}>
      <p className="full">Clocked in {fmt(modal.punch.day)}, {modal.punch.inTime}. {modal.punch.outTime?'Clocked out '+fmt(modal.punch.outDay)+' at '+modal.punch.outTime+'.':'Complete the missing clock-out.'}</p>
      {!modal.punch.outTime&&<><Input name="day" label="Clock-out date" type="date" min={modal.punch.day} max={today} value={modal.punch.day}/><Input name="time" label="Clock-out time" type="time"/></>}<Input label="Review reason" name="reason"/>
    </Editor>}
  </>
}
function StaffSelect({value}:any) {
  const {b}=useApp()
  return <Field label="Staff member"><select name="staffId" required defaultValue={value||''}><option value="">Choose employee</option>{b.staff.filter((x:any)=>x.active!==false).map((s:any)=><option key={s.id} value={s.id}>{s.name} · {s.role}</option>)}</select></Field>
}
function Shifts() {
  const {b,today,user,run}=useApp()
  const [modal,set]=useState<Row>(),close=()=>set(undefined)
  const edit=can(user,'payroll.edit')
  return <section className="card pad stack"><div className="between"><h2>Shift & pay rules</h2>{edit&&<button className="btn primary" onClick={()=>set({})}><Plus size={17}/>Set shift</button>}</div>
    <p className="muted">Add a new effective date to preserve prior rates. Weekly offs guide the register; mark them as paid before approving salary.</p>
    <CompactTable headers={['Employee','Effective from','Hours','Weekly off','Rate','Divisor','']} empty="No shifts configured">{[...b.shifts].sort((a:any,z:any)=>z.effective.localeCompare(a.effective)).map((s:any)=><tr key={s.id}><td>{b.staff.find((x:any)=>x.id===s.staffId)?.name}</td><td>{fmt(s.effective)}</td><td>{s.start} – {s.end}</td><td>{s.off||'—'}</td><td>{money(s.rate)} · {s.basis}</td><td>{s.basis==='Daily'?'1':s.divisor||'Calendar days'}</td><td>{edit&&<button className="link" onClick={()=>set(s)}>Edit</button>}</td></tr>)}</CompactTable>
    {modal&&<Editor title="Shift & pay rules" action="Save rule" close={close} save={(p:any)=>run('operations.shift',p,'Shift saved')}>
      <StaffSelect value={modal.staffId}/><Input type="date" name="effective" label="Effective from" value={modal.effective||today}/>
      <Input type="date" name="joined" label="Joined" value={modal.joined||today}/><Input type="date" name="left" label="Leaving date (optional)" value={modal.left} optional/>
      <Input type="time" name="start" label="Shift starts" value={modal.start||'08:00'}/><Input type="time" name="end" label="Shift ends" value={modal.end||'17:00'}/>
      <Field label="Pay basis"><select name="basis" defaultValue={modal.basis}><option>Daily</option><option>Monthly</option></select></Field><Amount name="rate" label="Rate (₹)" value={modal.rate}/>
      <Input type="number" name="divisor" label="Monthly divisor" min="0" max="31" value={modal.divisor||0}/><Input name="off" label="Weekly offs" value={modal.off??'Sunday'} optional/>
      <small className="full muted">Set the divisor to 0 to use actual calendar days. Daily rates always use 1.</small>
    </Editor>}
  </section>
}
function Statement({r}:any) {
  return <div className="stack ops-statement">
    <div><h2>{r.name}</h2><small>{r.month} · {r.units} payable units · rounded to {r.rounding.toLowerCase()}</small></div>
    <div className="ops-lines">{[['Base pay',r.base],['Additions',r.additions],['PT commission',r.commission],['Deductions',-r.deductions],['Net payable',r.amount]].map(([k,n]:any)=><div key={k} className="between"><span>{k}</span><strong>{money(n)}</strong></div>)}</div>
    {r.note&&<p>{r.note}</p>}
    {r.reviewer&&<p className="muted">Approved by {r.reviewer}{r.paid?' · Paid '+fmt(r.paid.date)+' by '+r.paid.method+' '+r.paid.reference:''}</p>}
    {!!(r.unmarked||r.unresolved)&&<div className="alert">{r.unmarked} unmarked days · {r.unresolved} punches to resolve. Complete the attendance register first.</div>}
    <CompactTable headers={['Date','Status','Units','Rate','Divisor']}>{r.lines.map((l:any)=><tr key={l.day}><td>{fmt(l.day)}</td><td>{l.status}</td><td>{l.units}</td><td>{money(l.rate)}</td><td>{l.divisor}</td></tr>)}</CompactTable>
  </div>
}
function Salary() {
  const {b,user,run,today,busy}=useApp()
  const [modal,set]=useState<Row>(), [draft,preview]=useState<Row>(),close=()=>set(undefined)
  const edit=can(user,'payroll.edit')
  const calculate=async(e:any)=>{e.preventDefault();const p=data(e.currentTarget),r=await run('operations.previewPay',p);if(r)preview({p,r})}
  return <>
    {can(user,'payroll')&&<form className="card pad stack" onSubmit={calculate} onChange={()=>preview(undefined)}>
      <h2>Monthly pay preview</h2><div className="ops-filters"><StaffSelect/><Input label="Pay period" type="month" name="month" value={today.slice(0,7)} max={today.slice(0,7)}/>
        <Amount label="Additions (₹)" name="additions" optional/><Amount label="Deductions (₹)" name="deductions" optional/><Amount label="Approved PT commission (₹)" name="commission" optional/>
        <Field label="Rounding"><select name="rounding"><option>Paise</option><option>Rupee</option></select></Field>
        <Input name="note" label="Adjustment note" optional/><button className="btn primary" disabled={busy}>Preview salary</button>
      </div>
      {draft&&<><Statement r={draft.r}/>{edit&&<button disabled={!!(draft.r.unmarked||draft.r.unresolved||busy)} className="btn primary" type="button" onClick={()=>set({approve:true})}>Approve & lock</button>}</>}
    </form>}
    <section className="card pad stack"><h2>Statements</h2>
      {!b.payruns.length&&<Empty title="No approved statements"/>}
      {[...b.payruns].reverse().map((r:any)=><div className="ops-line" key={r.id}><div><b>{r.name} · {r.month}</b><small>{money(r.amount)} · {r.reopened?'Reopened: '+r.reopened.reason:r.paid?'Paid '+fmt(r.paid.date):'Locked'}</small></div><div className="row"><button className="link" onClick={()=>set({view:r})}>Statement</button>
        {!r.reopened&&!r.paid&&edit&&<><button className="link" onClick={()=>set({reopen:r})}>Reopen</button>{r.amount>0&&<button className="btn small" onClick={()=>set({pay:r})}>Record payment</button>}</>}</div></div>)}
    </section>
    {modal?.approve&&draft&&<Editor title="Approve this statement?" action="Approve & lock" close={close} save={async()=>{const r=await run('operations.approve',{...draft.p,amount:draft.r.amount},'Salary approved');if(r)preview(undefined);return r}}><p className="full">{draft.r.name} · {draft.r.month} · {money(draft.r.amount)}. Attendance will be locked. Posting payment is a separate action.</p></Editor>}
    {modal?.pay&&<Editor title="Record salary payment" action="Post salary expense" close={close} save={(p:any)=>run('operations.pay',{...p,id:modal.pay.id},'Salary expense posted')}><p className="full">Confirm {money(modal.pay.amount)} was paid to {modal.pay.name}. A single salary expense will be linked to this payment.</p><Input type="date" name="date" label="Payment date" max={today} value={today}/><Method/><Input label="Reference" name="reference" optional/></Editor>}
    {modal?.reopen&&<Reason title="Reopen this statement?" action="Unlock period" close={close} save={(p:any)=>run('operations.reopen',{...p,id:modal.reopen.id},'Period unlocked')}/>}
    {modal?.view&&<Drawer title="Salary statement" onClose={close}><Statement r={modal.view}/></Drawer>}
  </>
}
function Team({page}:any) {
  const {user,go}=useApp()
  const tabs=[['attendanceStaff','Attendance','own'],['staff','Staff','staff'],['shifts','Shifts','payroll'],['salary','Salary','ownSalary']]
  return <><PageTitle title="Time & pay" subtitle="Keep staff shifts separate from member attendance."/>
    <div className="tabs">{tabs.filter(([k,,access])=>can(user,access)||k!=='staff'&&can(user,'payroll')).map(([k,label])=><button key={k} className={page===k?'active':''} onClick={()=>go(k)}>{label}</button>)}</div>
    {page==='shifts'?<Shifts/>:page==='salary'?<Salary/>:<Attendance/>}
  </>
}
export function Operations({page}:{page:string,memberId?:string,id?:string}) {
  const {b}=useApp()
  const screen:Record<string,any>={imports:Imports,shop:Shop,expenses:Expenses,reports:Reports,punch:Punch,attendanceStaff:Team,shifts:Team,salary:Team}
  const Screen=screen[page]
  return Screen?<div className="ops stack" key={b.id+page}><Screen page={page}/></div>:null
}
