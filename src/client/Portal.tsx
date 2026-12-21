import React,{useState,useEffect} from 'react'
import {useApp,Drawer,Field,Password,Avatar,Badge,Empty,fmt} from './ui'
import {Brand} from './main'
import {Training} from './Training'
import {Growth} from './Growth'
import {Dumbbell,ScanLine,CalendarCheck,UserRoundPlus,Clock3,ShieldCheck,UserRound,Building2,ArrowLeft,CheckCircle2,MapPin,LockKeyhole} from 'lucide-react'

export function Login({initial='login',member=false}:any){
 const {run,go,busy,error,demo,b,qr,token}=useApp()
 const [mode,change]=useState(member?'memberLogin':['signup','recovery'].includes(initial)?initial:'login')
 const [info,set]=useState<any>({dial:'+91'}),[challenge,verify]=useState<any>(),[count,tick]=useState(0),[legal,terms]=useState('')
 const signup=mode==='signup',recovery=mode.endsWith('ecovery'),staff=!member
 const field=(key:string)=>({value:info[key]||'',onChange:(e:any)=>set({...info,[key]:e.target.value})})
 useEffect(()=>{if(count>0){const t=setTimeout(()=>tick(count-1),1000);return()=>clearTimeout(t)}},[count])
 function open(next:string){change(next);verify(null);set({...info,password:'',pin:'',code:''})}
 async function send(){
  const res=await run('auth/'+mode,info)
  if(res?.challenge){verify(res);tick(30);set({...info,code:'',pin:info.pin||''})}
 }
 async function submit(e:any){
  e.preventDefault()
  if(challenge){await run('auth/verify',{challenge:challenge.challenge,code:info.code,newPassword:info.newPassword,pin:info.newPin});return}
  await send()
 }
 const title=challenge?'Verify your account':signup?'Create an owner account':recovery?'Recover your account':member?'Member sign-in':'Sign in to Setlane'
 return <div className={member?'member-auth':'auth-screen'}>{!member&&<Brand demo={demo}/>}<div className="card auth-card stack">
 {member&&<button className="link" style={{alignSelf:'start'}} onClick={()=>go(qr||'counter')}><ArrowLeft/>Back to {b.name}</button>}
 <h1>{title}</h1>
 <form onSubmit={submit} className="stack">
 {challenge?<><p className="muted">Enter the six-digit code sent to {member?'your registered email':info.email}. It expires in ten minutes. Check your spam folder too.</p>{challenge.demoCode&&<div className="alert">Demo inbox · Code <strong>{challenge.demoCode}</strong></div>}
 <Field label="Verification code"><input autoFocus required autoComplete="one-time-code" inputMode="numeric" maxLength={6} pattern="[0-9]{6}" {...field('code')}/></Field>
 {challenge.newPin&&<Field label="New four-digit PIN"><Password required inputMode="numeric" pattern="[0-9]{4}" maxLength={4} {...field('newPin')}/></Field>}
 {staff&&(recovery||info.password?.startsWith('Start-'))&&<Field label="New password · 15+ characters"><Password required minLength={15} {...field('newPassword')}/></Field>}
 <div className="between"><button className="link" type="button" onClick={()=>verify(null)}>{member?'Change mobile':'Change email'}</button><button className="link" type="button" onClick={send} disabled={count>0||busy}>Resend{count?' in '+count+'s':''}</button></div></>:member?<><Field label="Mobile number"><input type="tel" inputMode="tel" required autoComplete="tel" {...field('mobile')}/></Field>
 {recovery?<Field label="Date of birth (DDMMYYYY)"><input inputMode="numeric" pattern="[0-9]{8}" maxLength={8} required {...field('birth')}/></Field>:<Field label="Four-digit gym PIN"><Password inputMode="numeric" maxLength={4} pattern="[0-9]{4}" required {...field('pin')}/></Field>}</>:<>
 {signup&&<><div className="alert row"><Dumbbell size={18}/>Gym<CheckCircle2 size={17}/></div><Field label="Full name"><input required {...field('name')}/></Field></>}
 <Field label="Email"><input type="email" autoComplete="email" required {...field('email')}/></Field>
 {!recovery&&<Field label={'Password'+(signup?' · 15+ characters':'')}><Password required minLength={signup?15:1} autoComplete={signup?'new-password':'current-password'} {...field('password')}/></Field>}
 {signup&&<><div className="phone-fields"><Field label="Code"><input required {...field('dial')}/></Field><Field label="Mobile number"><input required type="tel" {...field('phone')}/></Field></div><Field label="Trial code (optional)"><input {...field('trial')}/></Field><div className="row"><input type="checkbox" aria-label="Accept terms and privacy notice" required checked={!!info.accept} onChange={e=>set({...info,accept:e.target.checked})}/><span>I accept the <button type="button" className="link" onClick={()=>terms('Terms')}>terms</button> and <button className="link" type="button" onClick={()=>terms('Privacy notice')}>privacy notice</button>.</span></div></>}
 </>}
 {error&&<div role="alert" className="alert bad">{error}</div>}<button className="btn primary" disabled={busy}>{busy?'Please wait…':challenge?'Verify and continue':signup?'Create account':recovery?'Send verification code':'Sign in'}</button>
 </form>
 {!challenge&&<div className="between"><button className="link" onClick={()=>open(recovery||signup?member?'memberLogin':'login':member?'memberRecovery':'recovery')}>{recovery||signup?'Back to sign in':member?'Forgot PIN?':'Forgot password?'}</button>{!member&&!signup&&!token&&<button className="link" onClick={()=>open('signup')}>Create owner account</button>}</div>}
 {member&&<p className="muted">Need a setup PIN? {b.phone?<a href={'tel:'+b.phone}>Call the front desk</a>:'Ask the front desk.'}</p>}
 {demo&&!challenge&&!signup&&!recovery&&<div className="demo-logins stack"><small>Demo only · Synthetic records</small>{member?<button className="btn" onClick={()=>set({mobile:'9000000001',pin:'2468'})}>Fill Asha’s demo details</button>:<div className="row">{['owner','manager','reception','trainer','helper','operator','empty'].map(role=><button key={role} className="btn small" onClick={()=>run('auth/demo',{email:role+'@setlane.test'})}>{role==='empty'?'Empty gym':role}</button>)}</div>}</div>}
 </div>
 {legal&&<Drawer title={legal} onClose={()=>terms('')}><p>{legal==='Terms'?'Use this workspace only for a gym you manage. Keep individual sign-ins private and verify receipts against your bank. Demo transactions move no money.':'We store contact and account details for authentication, branch operations and billing. Only collect member details with permission. Gym owners manage access, corrections and retention. Do not enter real personal data in demo mode.'}</p><small>Version 2026-12 · Demo terms for local evaluation</small></Drawer>}
 </div>
}
export function Setup(){
 const {user,run,busy,error,logout}=useApp()
 return <div className="auth-screen"><Brand/><form className="auth-card card stack" onSubmit={e=>{e.preventDefault();run('branch.add',Object.fromEntries(new FormData(e.currentTarget)),'Workspace ready')}}>
 <h1>Set up your gym</h1><p className="muted">Welcome, {user.name}. Start with your main branch. You can add hours, branding and staff in Gym settings.</p>
 <Field label="Gym name"><input name="name" autoFocus required/></Field><Field label="City"><input name="city"/></Field><Field label="Address"><textarea name="address"/></Field>
 <small>India · INR · Asia/Kolkata</small>{error&&<div className="alert bad">{error}</div>}<button className="btn primary" disabled={busy}>Create workspace</button><button type="button" className="link" onClick={()=>logout()}>Sign out</button></form></div>
}
export function PublicEntry({page}:any){
 const {b,qr,go,user,logout,today,demo}=useApp()
 const gate=qr==='gate'||qr==='card',allowed=['join','counter'].includes(qr)
 if(page==='memberLogin'||page==='login'||gate&&page!==qr)return <Login member/>
 const links=['instagram','facebook','youtube','whatsapp','group','review'].filter(k=>b[k])
 const app=page==='join'||page==='trial'
 return <div className="public-shell stack">
 <header className="between"><div className="row"><Avatar name={b.name} photo={b.logo} size={48}/><div><h2>{b.name}</h2><small>{b.city} · {fmt(today)}</small></div></div>{demo&&<Badge>Demo</Badge>}</header>
 {user.id&&<div className="alert stack">You’re signed in as staff. Sign out to use a member account on this device.<button className="btn" onClick={()=>logout('memberLogin')}>Sign out</button></div>}
 {page!==qr&&<button className="link" style={{alignSelf:'start'}} onClick={()=>go(qr)}><ArrowLeft/>Back</button>}
 {qr==='fitness'||allowed&&page==='fitness'?<Training page="fitness"/>:app&&allowed?<Growth page={page}/>:<>
 <div className="public-hero stack"><h1>{qr==='gate'?'Member check-in':qr==='card'?'Your member card':'Welcome to '+b.name}</h1>{b.description&&<p>{b.description}</p>}<div className="row"><Clock3 size={17}/>{b.hours[new Date(today).getUTCDay()]} today</div>{b.holidays&&<p>{b.holidays}</p>}{b.address&&<div className="row"><MapPin size={17}/>{b.address}</div>}
 {!user.id&&<button className="btn primary" onClick={()=>go('memberLogin')}><UserRound/>{qr==='gate'?'Sign in to check in':'My plan · Member sign-in'}</button>}</div>
 {allowed&&<><div className="grid2"><button className="btn" onClick={()=>go('join')}><UserRoundPlus/>Become a member</button><button className="btn" onClick={()=>go('trial')}><CalendarCheck/>Book a free trial</button></div>{b.settings.offer?.active&&b.settings.offer.text&&<div className="alert">{b.settings.offer.text}</div>}<button className="btn" onClick={()=>go('fitness')}><Dumbbell/>Fitness Corner</button>{!user.id&&b.settings.selfCheckin!==false&&<button className="btn" onClick={()=>go('memberLogin')}><ScanLine/>Check in</button>}</>}
 </>}
 <footer className="row">{b.phone&&<a href={'tel:'+b.phone}>Call front desk</a>}{links.map(k=><a key={k} href={b[k]} target="_blank" rel="noreferrer" style={{textTransform:'capitalize'}}>{k==='review'?'Google review':k}</a>)}</footer></div>
}
