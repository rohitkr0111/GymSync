import React,{useState,useRef,useEffect,useCallback,lazy,Suspense} from 'react'
import {createRoot} from 'react-dom/client'
import {LayoutDashboard,Users,ScanLine,CalendarDays,ContactRound,Bell,BellRing,Dumbbell,ClipboardList,Wallet,Package,ChartNoAxesCombined,Tags,ShoppingBag,ReceiptText,UsersRound,ShieldCheck,QrCode,Settings,Building2,PanelLeftClose,PanelLeftOpen,ChevronDown,Search,Menu,LogOut,Plus,ArrowLeftRight,Check,CheckCircle2,AlertCircle,Clock3,Import,Store,BadgePercent,UserRoundPlus,CreditCard,Banknote} from 'lucide-react'
import './styles.css'
import './shell.css'
import './work.css'
import {AppContext,useApp,can,link,Avatar,Drawer,Badge,Field,Empty} from './ui'
import {Brand} from './Brand'
import {Dashboard} from './Dashboard'
import {Login,Setup,PublicEntry} from './Portal'
import {Payments,Receipt,Review} from './Payments'
import {Portal} from './MemberPortal'
import {Members,Member,Plans,Admission} from './Members'
import {Training} from './Training'
import {Growth} from './Growth'
import {Admin} from './Admin'
const Operations=lazy(()=>import('./Operations').then(m=>({default:m.Operations})))
const routes:any[]=[
 ['Daily work','dashboard','Dashboard',LayoutDashboard,'members'],['','members','Members',Users],['','checkin','Check-in',ScanLine],['','inquiries','Inquiries',ContactRound],['','reminders','Reminders',BellRing],
 ['Coaching','classes','Classes',CalendarDays],['','clients','My clients',Dumbbell],['','charts','Workout & diet',ClipboardList],
 ['Money','payments','Payments',Wallet,'billing'],['','plans','Plans',Tags],['','shop','Shop',ShoppingBag],['','expenses','Expenses',ReceiptText],['','reports','Reports',ChartNoAxesCombined],
 ['Team','staff','Staff',UsersRound],['','attendanceStaff','Attendance',Clock3,'own'],['','salary','Salary',Banknote,'ownSalary'],
 ['Settings','qr','QR centre',QrCode,'settings'],['','branches','Branches',Building2,'owner'],['','settings','Gym settings',Settings,'settings'],['','subscription','Subscription',CreditCard,'owner']
]
const aux:any[]=[['','profile','Member',Users,'members'],['','review','Payment reviews',ShieldCheck,'confirm'],['','requests','Join requests',UserRoundPlus,'inquiries'],['','offers','Offers',BadgePercent,'settings'],['','imports','Import members',Import,'imports'],['','shifts','Shifts',Clock3,'payroll'],['','punch','Clock in',Clock3,'own']]
const permitted=(user:any,r:any)=>['attendanceStaff','salary'].includes(r[1])&&can(user,'payroll')?true:r[4]==='owner'?user.role==='owner':can(user,r[4]||r[1])
function Shell({page,id,children}:any){
 const {b,user,branches,go,logout,run,openMember,newMember,demo,active}=useApp()
 const [collapsed,setCollapsed]=useState(localStorage.collapsed==='true'),[menu,setMenu]=useState(''),[query,setQuery]=useState('')
 const visible=routes.filter(r=>permitted(user,r)&& (active||['subscription','branches'].includes(r[1])||r[1]==='reports'&&can(user,'export')))
 const pending=b.claims.filter((x:any)=>x.status==='pending').length+b.renewals.filter((x:any)=>x.status==='pending').length,requests=b.requests.filter((x:any)=>x.status==='pending').length
 const desk=()=>{setMenu('');if(innerWidth<=1024)setMenu('nav');else{localStorage.collapsed=String(!collapsed);setCollapsed(!collapsed)}}
 useEffect(()=>{setMenu('')},[page,id,b.id])
 useEffect(()=>{const key=(e:KeyboardEvent)=>{
  if(e.key==='Escape')setMenu('')
  if(document.querySelector('dialog[open]')||['INPUT','SELECT','TEXTAREA'].includes((e.target as HTMLElement)?.tagName))return
  if(e.key==='/'||((e.ctrlKey||e.metaKey)&&e.key==='k')){e.preventDefault();setQuery('');setMenu('search')}
 };const click=(e:any)=>{if(!e.target.closest('.menu-wrap,dialog,.rail,.menu-open'))setMenu('')};document.addEventListener('keydown',key);document.addEventListener('mousedown',click);return()=>{document.removeEventListener('keydown',key);document.removeEventListener('mousedown',click)}},[])
 const nav=(route:string,id?:string)=>{setMenu('');go(route,id)}
 const matching=b.members.filter((m:any)=>[m.name,m.mobile,m.number].join(' ').toLowerCase().includes(query.trim().toLowerCase())).slice(0,12)
 const toggle=(s:string)=>setMenu(menu===s?'':s)
 const crumbs=visible.filter(r=>['dashboard','members','checkin','classes','payments','clients','attendanceStaff'].includes(r[1])).slice(0,4)
 return <div className={(collapsed?'collapsed ':'')+(menu==='nav'?'expanded':'')}>
 {menu==='nav'&&<button className="scrim" aria-label="Close navigation" onClick={()=>setMenu('')}/>}
 <aside className="rail"><Brand demo={demo}/><nav aria-label="Workspace">
 {['Daily work','Coaching','Money','Team','Settings'].map(group=>{let category='';const links=routes.filter(r=>{if(r[0])category=r[0];return category===group&&visible.includes(r)})
 return links.length?<React.Fragment key={group}><div className="nav-group">{group}</div>{links.map(([,key,label,Icon])=><button className={'nav-item '+(page===key||page==='profile'&&key==='members'?'active':'')} key={key} title={label} onClick={()=>nav(key)}><Icon/><span>{label}</span>{key==='members'&&requests>0&&<em>{requests}</em>}</button>)}</React.Fragment>:null})}
 </nav><div className="rail-foot"><button className="nav-item" onClick={()=>{if(innerWidth<=1024)setMenu('');else desk()}} title="Toggle sidebar">{collapsed?<PanelLeftOpen/>:<PanelLeftClose/>}<span>{innerWidth<=1024?'Close menu':'Collapse menu'}</span></button></div></aside>
 <div className="workspace"><header className="topbar no-print"><button className="icon-btn menu-open" aria-label="Navigation" onClick={desk}><Menu/></button>
 <div className="menu-wrap"><button className="branch-button" onClick={()=>toggle('branch')} aria-expanded={menu==='branch'}>{b.logo?<img src={b.logo} alt=""/>:<span className="tile teal"><Building2/></span>}<span>{b.name}<small>{b.city||'Main branch'}</small></span><ChevronDown/></button>
 {menu==='branch'&&<div className="card popover left"><small>Switch branch</small>{branches.map((x:any)=><button key={x.id} onClick={()=>{setMenu('');if(b.id!==x.id)run('branch.switch',{id:x.id})}}>{x.name}{b.id===x.id&&<Check/>}</button>)}{user.role==='owner'&&<><hr/><button onClick={()=>nav('branches')}><Building2/>Manage branches</button></>}</div>}</div>
 <span className="top-divider"/><button className="search-button" aria-label="Global search" onClick={()=>{setQuery('');setMenu('search')}}><Search/><span>Search members, phone or ID</span><kbd>/</kbd></button>
 <div className="top-end"><div className="menu-wrap"><button className="icon-btn bell" aria-label="Notifications" onClick={()=>toggle('alerts')}><Bell/>{(pending>0||requests>0)&&<i/>}</button>{menu==='alerts'&&<div className="card popover"><small>Notifications</small>{pending>0&&<button onClick={()=>nav('review')}><ShieldCheck/>{pending} payment reviews</button>}{requests>0&&<button onClick={()=>nav('requests')}><Users/>{requests} join requests</button>}{b.settings.lastSummary&&<small>{b.settings.lastSummary}</small>}{!pending&&!requests&&<small>You’re up to date.</small>}</div>}</div>
 <span className="top-divider"/><div className="menu-wrap"><button className="account-button" aria-label="Account menu" onClick={()=>toggle('account')}><Avatar name={user.name}/><span>{user.name}<small style={{textTransform:'capitalize'}}>{user.role}</small></span><ChevronDown/></button>
 {menu==='account'&&<div className="card popover"><small>{user.email}</small>{can(user,'settings')&&<button onClick={()=>nav('settings')}><Settings/>Gym settings</button>}{demo&&<button onClick={()=>logout('signup')}><Plus/>Create owner account</button>}{demo&&<button onClick={()=>logout('login')}><ArrowLeftRight/>Switch demo role</button>}<button onClick={()=>logout('login')}><LogOut/>Sign out</button></div>}</div></div></header>
 <main className="content">{children}</main></div>
 <nav className="bottom-nav" aria-label="Quick navigation">{crumbs.map(([,key,label,Icon])=><button key={key} className={page===key?'active':''} onClick={()=>nav(key)}><Icon/>{label==='dashboard'?'Home':label}</button>)}<button onClick={()=>setMenu('nav')}><Menu/>More</button></nav>
 {menu==='search'&&<Drawer title="Search workspace" onClose={()=>setMenu('')}><div className="stack"><input placeholder="Member name, mobile or number" aria-label="Search" value={query} onChange={e=>setQuery(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'&&matching[0])nav(user.role==='trainer'?'clients':'profile',matching[0].id)}}/>{can(user,'members.edit')&&<button className="btn" onClick={()=>{setMenu('');newMember()}}><Plus/>New member</button>}
 {matching.map((m:any)=><button className="search-result" key={m.id} onClick={()=>nav(user.role==='trainer'?'clients':'profile',m.id)}><Avatar name={m.name} photo={m.photo}/><span>{m.name}<small>{m.number} · {m.mobile}</small></span></button>)}
 {!matching.length&&<Empty title="No members found"/>}{visible.filter((r:any)=>r[2].toLowerCase().includes(query.toLowerCase())).map(([,key,label,Icon])=><button key={key} className="search-result" onClick={()=>nav(key)}><Icon/>{label}</button>)}</div></Drawer>}
 </div>
}
const token=new URLSearchParams(location.search).get('q')||''
const readRoute=()=>location.hash.slice(1).split('/').map(decodeURIComponent)
function App(){
 const [state,set]=useState<any>(),[route,setRoute]=useState(readRoute),[fatal,fail]=useState(''),[busy,lock]=useState(false),[toast,show]=useState<any>(),[admission,form]=useState<any>(),[receipt,print]=useState('')
 const pending=useRef(false),seq=useRef(0),timer=useRef<any>(null),retry=useRef<any>(null)
 const clearError=useCallback(()=>show((current:any)=>current?.error?null:current),[])
 const notify=useCallback((message:string,error=false)=>{show({message,error});clearTimeout(timer.current);timer.current=setTimeout(()=>show(null),error?8500:3400)},[])
 const go=useCallback((page:string,id='')=>{
  const next='#'+page+(id?'/'+encodeURIComponent(id):'')
  if(location.hash!==next){history.replaceState({...history.state,scrollY:window.scrollY},'');history.pushState({internal:true},'',next)}
  setRoute(readRoute());show(null);window.scrollTo(0,0)
 },[])
 const params=()=>token?'?q='+encodeURIComponent(token):sessionStorage.branch?'?branch='+encodeURIComponent(sessionStorage.branch):''
 async function api(path:string,body?:any){
  const res=await fetch('/api/'+path+(path.startsWith('auth/')&&!token?'':params()),body?{method:'POST',headers:{'Content-Type':'application/json','X-GymSync':'1'},body:JSON.stringify(body)}:{})
  const out=await res.json()
  if(!res.ok)throw Object.assign(new Error(out.error||'Request failed.'),{status:res.status})
  return out
 }
 async function refresh(first=false){
  const n=++seq.current
  try{
   let data=await api('state')
   if(first&&data.demo&&!token&&!data.b&&!data.user.id&&!localStorage.signedOut&&!location.hash){
    await api('auth/demo',{email:'owner@gymsync.test'});data=await api('state')
   }
   if(seq.current!==n)return
   if(!token&&data.b)sessionStorage.branch=data.b.id
   if(data.user.id!==state?.user?.id||data.b?.id!==state?.b?.id||data.active!==state?.active||JSON.stringify(data.user.permissions)!==JSON.stringify(state?.user?.permissions)){form(null);print('')}
   set(data);fail('')
  }catch(e:any){
   if(!token&&e.status===403&&sessionStorage.branch){sessionStorage.removeItem('branch');return refresh()}
   if(!first&&state&&!e.status){notify('Offline. Changes cannot be saved until you reconnect.',true);return}
   fail(e.message)
  }
 }
 async function run(action:string,payload:any={},success?:string){
  if(pending.current)return null
  pending.current=true;lock(true);show(null)
  const fingerprint=JSON.stringify([params(),action,payload]),key=retry.current?.fingerprint===fingerprint?retry.current.key:crypto.randomUUID()
  try{
   const auth=action.startsWith('auth/'),out=await api(auth?action:'actions',auth?payload:{action,payload,key})
   retry.current=null
   if(auth&&(out.challenge||out.logout))return out
   if(out.switchTo||auth){sessionStorage.removeItem('branch');if(out.switchTo)sessionStorage.branch=out.switchTo;go('');if(auth)localStorage.signedOut='1'}
   if(!['operations.report','operations.previewImport','operations.previewPay','operations.code'].includes(action))await refresh()
   if(success)notify(success)
   return out
  }catch(e:any){if(!e.status)retry.current={fingerprint,key};notify(e.status?e.message:'Connection lost. Retry the same action to check whether it saved.',true);return null}
  finally{pending.current=false;lock(false)}
 }
 async function logout(page='login'){
  const result=await run('auth/logout')
  if(result){localStorage.signedOut='1';for(const k of Object.keys(sessionStorage))if(k==='branch'||k.startsWith('members:'))sessionStorage.removeItem(k);history.replaceState({},'','/'+(token?'?q='+token:'')+'#'+page);location.reload()}
 }
 useEffect(()=>{refresh(true);const pop=()=>{setRoute(readRoute());form(null);print('');setTimeout(()=>scrollTo(0,history.state?.scrollY||0),60)};window.addEventListener('popstate',pop);return()=>window.removeEventListener('popstate',pop)},[])
 useEffect(()=>{if(!state)return;const sync=()=>{if(!pending.current&&!document.hidden)refresh()};const interval=setInterval(sync,20000);window.addEventListener('online',sync);return()=>{clearInterval(interval);window.removeEventListener('online',sync)}},[state])
 if(fatal)return <div className="loader"><div className="card pad stack"><h2>Unable to open workspace</h2><p>{fatal}</p><button className="btn" onClick={()=>location.reload()}>Try again</button><a href="/#login">Return to sign in</a></div></div>
 if(!state)return <div className="loader" role="status">Opening GymSync…</div>
 const {user,b,qr,active}=state
 const [requested,id]=route
 const fallback=user.role==='trainer'?'clients':user.role==='member'?'home':user.role==='helper'?'attendanceStaff':routes.find(r=>permitted(user,r))?.[1]||'dashboard'
 const page=!active&&b&&user.role==='owner'&&!['reports','branches'].includes(requested)?'subscription':requested||fallback
 const close=()=>{form(null);show(null)}
 const value={...state,page,id,go,refresh,run,notify,clearError,busy,error:toast?.error?toast.message:'',logout,token,link,openMember:(id:string)=>go('profile',id),openReceipt:print,newMember:()=>form({}),sell:(memberId:string)=>form({memberId}),collect:(billId:string)=>form({billId})}
 function screen(){
  if(b&&!active&&['member','public'].includes(user.role))return <div className="loader"><Empty title="This branch is inactive" text="Please contact the front desk."/></div>
  if(user.role==='public')return token&&qr!=='staff'?<PublicEntry page={requested||qr}/>:<Login initial={requested}/>
  if(user.role==='operator')return <main className="content"><header className="between platform-bar"><Brand demo={state.demo}/><button className="btn" onClick={()=>logout()}>Sign out</button></header><Admin page="operator"/></main>
  if(!b)return <Setup/>
  if(user.role==='member')return <Portal page={requested|| (qr==='gate'?'gate':'home')}/>
  let body:any
  if(!active&&user.role!=='owner'&&!(page==='reports'&&can(user,'export')&&can(user,'reports')))body=<Empty title="This branch is inactive" text="Ask the owner to renew access, or switch to an active branch."/>
  else if(active&&qr==='staff')body=<Operations page="punch"/>
  else if(qr==='card'&&state.cardId&&!requested)body=<Member id={state.cardId}/>
  else if(active&&token&&qr!=='card')return <PublicEntry page={requested||qr}/>
  else if(![...routes,...aux].some(r=>r[1]===page&&permitted(user,r))||!active&&!['subscription','reports','branches'].includes(page))body=<Empty title="Access unavailable" text="Contact your branch owner or choose another page."/>
  else if(page==='dashboard')body=<Dashboard/>
  else if(page==='members')body=<Members filter={id}/>
  else if(page==='profile')body=<Member id={id}/>
  else if(page==='payments')body=<Payments filter={id}/>
  else if(page==='plans')body=<Plans/>
  else if(page==='review')body=<Review/>
  else if(['charts','classes','clients','checkin'].includes(page))body=<Training page={page} id={id}/>
  else if(['requests','reminders','offers','inquiries'].includes(page))body=<Growth page={page} id={id}/>
  else if(['shifts','attendanceStaff','salary','reports','shop','expenses','imports','punch'].includes(page))body=<Operations page={page} id={id}/>
  else body=<Admin page={page} id={id}/>
  return <Shell page={page} id={id}><div key={b.id+page+(id||'')}>{body}</div></Shell>
 }
 return <AppContext.Provider value={value}><Suspense fallback={<div className="loader">Loading workspace…</div>}>{screen()}</Suspense>
 {admission&&<Admission {...admission} onClose={close}/>}{receipt&&<Receipt id={receipt} onClose={()=>print('')}/>}
 {toast&&<div className={'toast '+(toast.error?'error':'')} role={toast.error?'alert':'status'}>{toast.error?<AlertCircle size={18}/>:<CheckCircle2 size={18}/>}{toast.message}</div>}
 </AppContext.Provider>
}
createRoot(document.getElementById('root')!).render(<App/>)
