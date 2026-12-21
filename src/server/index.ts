import express from 'express'
import helmet from 'helmet'
import cookieParser from 'cookie-parser'
import {rateLimit} from 'express-rate-limit'
import {resolve} from 'node:path'
import {writeFileSync} from 'node:fs'
import {createHmac,randomBytes} from 'node:crypto'
import {auth,identify,digest} from './auth.ts'
import {assert,id,requireAccess,active} from './core.ts'
import {transaction,demo,root} from './store.ts'
import {view,dispatch,populate} from './service.ts'
import {z} from 'zod'
const app=express(),built=process.argv.includes('--built'),port=Number(process.env.PORT||4173)
if(!demo)assert(process.env.APP_ORIGIN?.startsWith('https://')&&built,'Use a built client and HTTPS APP_ORIGIN.')
if(demo)await transaction(populate)
app.disable('x-powered-by')
app.use(helmet({contentSecurityPolicy:built?{directives:{'img-src':["'self'",'data:','blob:'],'connect-src':["'self'"]}}:false,strictTransportSecurity:!demo,crossOriginOpenerPolicy:false}))
app.use(cookieParser())
app.get('/health',async(req,res)=>{await transaction(db=>assert(db.schema===1,'Migration needed.'),true);res.json({status:'ok',storage:process.env.MONGODB_URI?'mongodb':'sqlite-demo'})})
app.use('/api',(req,res,next)=>{
 res.set('Cache-Control','no-store').set('X-Request-Id',id())
 if(req.method!=='GET'){
  const origin=process.env.APP_ORIGIN||req.protocol+'://'+req.get('host')
  assert(req.get('origin')===origin&&req.get('X-Setlane')==='1','Refresh this page to continue.',403)
 }
 next()
},rateLimit({windowMs:60000,limit:demo?900:180,standardHeaders:true,legacyHeaders:false,message:{error:'Please wait before trying again.'}}))
const context=(db:any,req:any)=>identify(db,req.cookies.sl,String(req.query.branch||''),String(req.query.q||''))
app.get('/api/state',async(req,res)=>res.json(await transaction(db=>view(db,context(db,req)),true)))
app.post('/api/auth/:action',rateLimit({windowMs:60000,limit:demo?100:16,message:{error:'Too many attempts. Wait a minute.'}}),express.json({limit:'8kb'}),async(req,res)=>{
 const out:any=await transaction(db=>auth(db,String(req.params.action),req.body,identify(db,req.cookies.sl,undefined,String(req.query.q||'')),req.cookies.sl))
 if(out.failure)return res.status(401).json({error:out.failure})
 if(out.sid){res.cookie('sl',out.sid,{httpOnly:true,sameSite:'lax',secure:!demo,path:'/',maxAge:8*3600000});delete out.sid}
 if(out.logout)res.clearCookie('sl');res.json(out)
})
app.post('/api/actions',express.json({limit:'12mb'}),async(req,res)=>{
 const parsed=z.object({action:z.string().max(80),payload:z.record(z.string(),z.unknown()),key:z.uuid()}).safeParse(req.body)
 assert(parsed.success,'Invalid request.');if(!parsed.success)return
 const {key,action,payload}=parsed.data
 const result=await transaction(db=>{
  const c=context(db,req)
  const scope=[c.user.id,c.b?.id,c.qr,action,key].join(':')
  const old=db.requests.find((r:any)=>r.scope===scope)
  const hashed=digest(JSON.stringify(payload))
  if(old){assert(old.hashed===hashed,'Retry key already used.',409);return old.result}
  const out=dispatch(db,c,action,payload)
  if(out&&JSON.stringify(out).length<2500&&!['operations.code','operations.previewPay','operations.report'].includes(action)){
   const {pin,credential,...safe}=out;db.requests.push({scope,hashed,result:safe,expires:Date.now()+86400000});db.requests=db.requests.filter((x:any)=>x.expires>Date.now()).slice(-8000)
  }
  return out
 })
 res.json(result)
})
const signing=process.env.FILE_SIGNING_KEY||randomBytes(48)
const sign=(s:string)=>createHmac('sha256',signing).update(s).digest('hex')
app.post('/api/files',express.raw({type:'application/octet-stream',limit:'4mb'}),async(req,res)=>{
 const data=req.body;assert(Buffer.isBuffer(data),'Upload a file.')
 const type=data.subarray(0,5).toString()==='%PDF-'?'application/pdf':data.subarray(0,3).toString('hex')==='ffd8ff'?'image/jpeg':data.subarray(0,8).toString('hex')==='89504e470d0a1a0a'?'image/png':''
 assert(type,'Choose a JPG, PNG or PDF.')
 const fileId=id()
 await transaction(db=>{const c=context(db,req);requireAccess(c,'expenses.edit');assert(active(c.b,c.today),'Inactive branch.',403);writeFileSync(resolve(root,fileId),data,{flag:'wx',mode:0o600});db.files.push({id:fileId,branchId:c.b.id,type,by:c.user.id})})
 res.json({id:fileId})
})
app.get('/api/files/:id',async(req,res)=>{
 const file=await transaction(db=>{
  const c=context(db,req);requireAccess(c,'expenses')
  const f=db.files.find((x:any)=>x.id===req.params.id&&x.branchId===c.b.id)
  assert(f&&active(c.b,c.today),'File not found.',404)
  c.b.audit.push({id:id(),action:'file.read',actor:c.user.id,target:f.id,now:c.now});return f
 })
 const exp=Number(req.query.expires),signature=(x:number)=>sign([req.cookies.sl,file.id,x].join(':'))
 if(!exp){const end=Date.now()+60000;return res.redirect('/api/files/'+file.id+'?branch='+file.branchId+'&expires='+end+'&signature='+signature(end))}
 assert(exp>Date.now()&&req.query.signature===signature(exp),'File link expired.',403)
 res.type(file.type).set('Content-Disposition','attachment; filename="expense.'+file.type.split('/')[1]+'"').sendFile(resolve(root,file.id),{dotfiles:'allow'})
})
app.use('/api',(req,res)=>res.status(404).json({error:'Unknown endpoint.'}))
app.use((err:any,req:any,res:any,next:any)=>{
 const status=err.status||500
 if(status===500)console.error('Request failed',res.get('X-Request-Id'),err.name,err.code)
 res.status(status).json({error:status===500?'Unable to save. No changes confirmed.':err.type?'Invalid or oversized input.':err.message,requestId:res.get('X-Request-Id')})
})
if(built){app.use(express.static(resolve('dist')));app.get('/{*splat}',(req,res)=>res.sendFile(resolve('dist/index.html')))}
else{
 const {createServer}=await import('vite')
 const vite=await createServer({server:{middlewareMode:true,fs:{deny:['**/.data/**','**/src/server/**','**/.env*','**/*.sqlite*','**/private/**']}},appType:'spa'})
 app.use(vite.middlewares)
}
app.listen(port,process.env.HOST||'127.0.0.1',()=>console.log('Setlane: http://127.0.0.1:'+port))
