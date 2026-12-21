import React,{useContext,useEffect,useRef,useState,createContext} from 'react'
import {X,Inbox,ChevronDown,Check,Copy,Eye,EyeOff} from 'lucide-react'
import QRCode from 'qrcode'
export const AppContext=createContext<any>(null)
export const useApp=()=>useContext(AppContext)
export const money=(v:number)=>new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',minimumFractionDigits:v%100?2:0,maximumFractionDigits:2}).format((v||0)/100)
export const rupees=(s:any)=>Math.round(Number(s||0)*100)
export const fmt=(s:string)=>s&&Number.isFinite(Date.parse(s))?new Date(s.slice(0,10)+'T00:00:00Z').toLocaleDateString('en-GB',{day:'numeric',month:'short',year:'numeric',timeZone:'UTC'}):'—'
export const todayPlus=(s:string,n:number)=>s&&Number.isFinite(Date.parse(s))?new Date(Date.parse(s)+n*86400000).toISOString().slice(0,10):''
export const diff=(a:string,b:string)=>Math.round((Date.parse(a)-Date.parse(b))/86400000)
export const can=(u:any,k:string)=>!!u&&(u.role==='owner'||(k!=='confirm'||u.role==='manager')&&(u.permissions?.includes(k)||k.endsWith('.edit')&&u.permissions?.includes(k.slice(0,-5))&&!u.permissions.includes(k.slice(0,-5)+'.read')))
export const sum=(rows:any[],key='amount')=>rows.reduce((s,r)=>s+(r[key]||0),0)
export const due=(b:any,bill:any)=>!bill||bill.void?0:bill.total-sum(b.payments.filter((p:any)=>p.billId===bill.id))
export const balance=(b:any,m:any)=>b.bills.filter((bill:any)=>bill.memberId===m.id).reduce((n:number,x:any)=>n+due(b,x),0)
export const valid=(t:any,today:string)=>t.start<=today&&t.end>=today&&(!t.cancelled||t.cancelled>today)
export const frozen=(t:any,today:string)=>!!t&&t.frozenFrom<=today&&t.frozenUntil>=today
export const current=(b:any,m:any,day:string,type='Gym')=>b.terms.find((t:any)=>t.memberId===m.id&&t.type===type&&valid(t,day))
export const initials=(s:string)=>String(s||'?').trim().split(/\s+/).map(x=>x[0]).slice(0,2).join('').toUpperCase()
export const time12=(s:string)=>s?String(+s.slice(0,2)%12||12)+s.slice(2,5)+(+s.slice(0,2)>=12?' PM':' AM'):'—'
export const link=(token:string)=>location.origin+'/?q='+encodeURIComponent(token)
export const chat=(m:any,text='')=>'https://wa.me/91'+m.mobile+'?text='+encodeURIComponent(text)
export async function copy(s:string){await navigator.clipboard.writeText(s)}
export function CopyButton({value,label='Copy link'}:any){const {notify}=useApp();return <button type="button" className="btn" onClick={()=>copy(value).then(()=>notify('Copied')).catch(()=>prompt('Copy this text',value))}><Copy/>{label}</button>}
export function fileUrl(id:string){return '/api/files/'+encodeURIComponent(id)+'?branch='+encodeURIComponent(sessionStorage.branch||'')}
export async function upload(file:File){
 const res=await fetch('/api/files?branch='+encodeURIComponent(sessionStorage.branch||''),{method:'POST',headers:{'Content-Type':'application/octet-stream','X-GymSync':'1'},body:file})
 const out=await res.json();if(!res.ok)throw new Error(out.error);return out.id
}
export function QR({value,size=180}:any){
 const [url,set]=useState('')
 useEffect(()=>{if(value)QRCode.toDataURL(value,{width:Math.max(480,size*2),margin:4,errorCorrectionLevel:'M'}).then(set)},[value,size])
 return url?<img alt="Scannable QR code" width={size} height={size} src={url}/>:null
}
export function Avatar({name,photo,size=36}:any){
 const index=[...String(name)].reduce((n,c)=>n+c.charCodeAt(0),0)%6
 return <span className={'avatar av'+index} style={{width:size,height:size,fontSize:size*.36}} aria-hidden>{photo?<img src={photo} alt=""/>:initials(name)}</span>
}
export function PageTitle({title,subtitle,children}:any){return <div className="between page-title"><div><h1>{title}</h1>{subtitle&&<div className="muted subtitle">{subtitle}</div>}</div>{children&&<div className="actions">{children}</div>}</div>}
export function Field({label,children,hint,className=''}:any){return <label className={'field '+className}><span>{label}</span>{children}{hint&&<small>{hint}</small>}</label>}
export function Empty({title,text,children}:any){return <div className="empty"><Inbox size={25}/><strong>{title||'No records yet'}</strong>{text&&<span>{text}</span>}{children}</div>}
export function Badge({tone='neutral',children}:any){return <span className={'badge '+tone}>{children}</span>}
export function Password(props:any){const [show,set]=useState(false);return <span className="pass"><input {...props} type={show?'text':'password'}/><button type="button" className="icon-btn" aria-label={show?'Hide password':'Show password'} onClick={()=>set(!show)}>{show?<EyeOff/>:<Eye/>}</button></span>}
export function Drawer({title,onClose,footer,wide,children}:any){
 const ref=useRef<HTMLDialogElement>(null),{error,busy,clearError}=useApp()
 const last=useRef(onClose);last.current=onClose
 useEffect(()=>{const el=ref.current!,prior=document.activeElement as HTMLElement
  el.showModal();document.body.classList.add('locked')
  const target=el.querySelector<HTMLElement>('[autofocus],input:not([type=hidden]),select,textarea');target?.focus()
  return ()=>{el.close();clearError();if(!document.querySelector('dialog[open]'))document.body.classList.remove('locked');prior?.focus({preventScroll:true})}},[clearError])
 return <dialog ref={ref} className={wide?'wide':''} aria-label={typeof title==='string'?title:'Details'} onCancel={e=>{e.preventDefault();if(!busy)last.current()}} onMouseDown={e=>{if(e.target===ref.current&&e.clientX<ref.current.getBoundingClientRect().left&&!busy)onClose()}}>
 <div className="drawer"><div className="between drawer-head"><h2>{title}</h2><button className="icon-btn" type="button" aria-label="Close" onClick={onClose}><X/></button></div><div className="drawer-body">{children}</div>{error&&<div className="alert bad" role="alert">{error}</div>}{footer&&<div className="drawer-footer">{footer}</div>}</div></dialog>
}
export function Photo({value,onChange,label='Photo'}:any){
 const {notify}=useApp()
 return <div className="row">{value&&<Avatar name="" size={60} photo={value}/>}<Field label={label}><input type="file" accept="image/png,image/webp,image/jpeg" onChange={async e=>{
  try{const file=e.target.files?.[0];if(!file)return;if(file.size>6e6)throw Error()
   const bitmap=await createImageBitmap(file),size=Math.min(bitmap.width,bitmap.height),canvas=document.createElement('canvas')
   canvas.width=canvas.height=320;canvas.getContext('2d')!.drawImage(bitmap,(bitmap.width-size)/2,(bitmap.height-size)/2,size,size,0,0,320,320)
   onChange(canvas.toDataURL('image/jpeg',.85));bitmap.close()
  }catch{notify('Choose a valid photo up to 6 MB.',true)}
 }}/></Field>{value&&<button type="button" className="link" onClick={()=>onChange('')}>Remove</button>}</div>
}
export function DateField({value,onChange,label,...props}:any){
 const display=(v:string)=>v?.split('-').reverse().join('/')||''
 const [text,set]=useState(display(value))
 useEffect(()=>set(display(value)),[value])
 return <Field label={label}><input {...props} placeholder="DD/MM/YYYY" inputMode="numeric" value={text} pattern="[0-9]{2}/[0-9]{2}/[0-9]{4}" onChange={e=>{const s=e.target.value;set(s);if(!s||s.length===10)onChange(s.split('/').reverse().join('-'))}}/></Field>
}
