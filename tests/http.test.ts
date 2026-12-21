import test from 'node:test'
import assert from 'node:assert/strict'
import {createHmac,randomUUID} from 'node:crypto'
import {existsSync,mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {createServer} from 'node:net'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawn,execFileSync} from 'node:child_process'
import {once} from 'node:events'

test('S20/S22 · HTTP authorization, file tickets, support expiry, retry keys and backup recovery', {timeout:60000},async()=>{
 const socket=createServer().listen(0,'127.0.0.1')
 await once(socket,'listening')
 const addr=socket.address()
 if(!addr||typeof addr==='string')throw new Error('Expected a local address')
 await new Promise<void>(resolve=>socket.close(()=>resolve()))
 const origin='http://127.0.0.1:'+addr.port
 const dir=mkdtempSync(join(tmpdir(),'gymsync-http-'))
 const env={...process.env,DEMO:'true',APP_ORIGIN:origin,MONGODB_URI:'',NODE_ENV:'test',HOST:'127.0.0.1',PORT:String(addr.port),DATA_DIR:dir,BILLING_WEBHOOK_SECRET:randomUUID()}
 const server=spawn(process.execPath,['src/server/index.ts','--built'],{env,stdio:['ignore','pipe','inherit']})
 const exited=once(server,'exit')
 const headers={origin,'x-gymsync':'1','content-type':'application/json'}
 function post(cookie:string,path:string,body:any){return fetch(origin+path,{method:'POST',headers:{...headers,cookie},body:JSON.stringify(body)})}
 const act=(cookie:string,action:string,payload:any,key=randomUUID())=>post(cookie,'/api/actions',{action,payload,key})
 async function login(role:string){
  const res=await post('','/api/auth/demo',{email:role+'@gymsync.test'})
  assert.equal(res.status,200);return res.headers.get('set-cookie')!.split(';')[0]
 }
 const state=async(cookie:string)=>(await fetch(origin+'/api/state',{headers:{cookie}})).json() as Promise<any>
 try{
  await Promise.race([once(server.stdout!,'data'),exited.then(()=>{throw new Error('Test server failed to start')})])
  assert.ok(existsSync(join(dir,'gymsync.sqlite')))
  const legacy=await fetch(origin+'/api/auth/demo',{method:'POST',headers:{origin,'x-setlane':'1','content-type':'application/json'},body:JSON.stringify({email:'helper@gymsync.test'})})
  assert.equal(legacy.status,200)
  const owner=await login('owner'),reception=await login('reception'),operator=await login('operator'),other=await login('empty')
  const s=await state(owner),bill=s.b.bills[0],claim=s.b.claims[0]
  assert.equal((await act(reception,'claim.review',{id:claim.id,checked:true,confirm:true})).status,403)
  assert.equal((await fetch(origin+'/api/actions',{method:'POST',headers:{cookie:owner}})).status,403)
  assert.equal((await fetch(origin+'/api/state?branch='+s.b.id,{headers:{cookie:other}})).status,403)
  const members=await (await fetch(origin+'/api/records/members?limit=1&search=Asha',{headers:{cookie:owner}})).json() as any
  assert.equal(members.rows.length,1);assert.equal(members.rows[0].pinHash,undefined)
  assert.equal((await fetch(origin+'/api/records/expenses',{headers:{cookie:reception}})).status,403)
  const p={billId:bill.id,amount:25000,method:'Cash'},key=randomUUID()
  const first=await act(owner,'collect',p,key)
  assert.equal(first.status,200)
  const replay=await act(owner,'collect',p,key)
  assert.deepEqual(await first.json(),await replay.json())
  assert.equal((await state(owner)).b.payments.length,s.b.payments.length+1)
  assert.equal((await act(owner,'collect',{...p,amount:23000},key)).status,409)
  const order=await act(owner,'subscription.order',{tier:'Studio'})
  assert.equal(order.status,200)
  const {orderId}=await order.json() as any
  const amount=s.policy.tiers.find((t:any)=>t.name==='Studio').fee
  const event={eventId:randomUUID(),type:'order.paid',branchId:s.b.id,orderId,amount,currency:'INR',reference:'TEST-GATEWAY-1'}
  const raw=JSON.stringify(event),stamp=String(Math.floor(Date.now()/1000))
  const signature=createHmac('sha256',env.BILLING_WEBHOOK_SECRET).update(stamp+'.'+raw).digest('hex')
  const callback=(body:string)=>fetch(origin+'/integrations/billing',{method:'POST',body,
    headers:{'content-type':'application/json','x-timestamp':stamp,'x-signature':signature}})
  assert.equal((await callback(raw+' ')).status,401)
  const deliveries=await Promise.all([callback(raw),callback(raw)])
  const duplicates=await Promise.all(deliveries.map(async response=>{
   assert.equal(response.status,200)
   return (await response.json() as any).duplicate
  }))
  assert.deepEqual(duplicates.sort(),[false,true])
  const settled=await state(owner)
  assert.equal(settled.b.orders.find((o:any)=>o.id===orderId).status,'paid')
  assert.equal(settled.b.payments.length,s.b.payments.length+1)
  const grant=await act(owner,'support.grant',{operatorId:s.support.operators[0].id,topic:'Setup',approved:true,minutes:15})
  assert.equal(grant.status,200)
  const {id}=await grant.json() as any
  const request={branch:s.b.id,id},inspectKey=randomUUID()
  const inspect=await act(operator,'support.inspect',request,inspectKey)
  assert.equal(inspect.status,200)
  assert.equal((await inspect.json() as any).diagnostics.activePlans,5)
  assert.equal((await act(owner,'support.revoke',{id})).status,200)
  assert.equal((await act(operator,'support.inspect',request,inspectKey)).status,403)
  const file=readFileSync('public/mark.svg')
  const upload=(data:Buffer)=>fetch(origin+'/api/files',{method:'POST',headers:{...headers,cookie:owner,'content-type':'application/octet-stream'},body:data})
  assert.equal((await upload(file)).status,400)
  const sample=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M/wHwAF/gL+3Mx7WQAAAABJRU5ErkJggg==','base64')
  const res=await upload(sample);assert.equal(res.status,200)
  const fileId=(await res.json() as any).id
  const filePath=origin+'/api/files/'+fileId
  assert.equal((await fetch(filePath,{headers:{cookie:reception}})).status,403)
  assert.equal((await fetch(filePath,{headers:{cookie:other}})).status,403)
  const redirect=await fetch(filePath,{headers:{cookie:owner},redirect:'manual'})
  assert.equal(redirect.status,302)
  const ticket=new URL(redirect.headers.get('location')!,origin)
  const downloaded=await fetch(ticket,{headers:{cookie:owner}})
  assert.equal(downloaded.status,200);assert.deepEqual(Buffer.from(await downloaded.arrayBuffer()),sample)
  ticket.searchParams.set('expires','1')
  assert.equal((await fetch(ticket,{headers:{cookie:owner}})).status,403)
  const qr=s.b.qr.gate
  assert.equal((await act(owner,'qr.replace',{key:'gate'})).status,200)
  assert.equal((await fetch(origin+'/api/state?q='+qr)).status,410)
  await post(owner,'/api/auth/logout',{})
  assert.equal((await state(owner)).user.role,'public')
  const restored=join(dir,'restored'),backup=join(dir,'backup.json'),snapshot=join(dir,'roundtrip.json')
  function manage(op:string,path:string,root:string){execFileSync(process.execPath,['src/server/manage.ts',op,path],{env:{...env,DATA_DIR:root}})}
  manage('backup',backup,dir);manage('restore',backup,restored);manage('backup',snapshot,restored)
  assert.deepEqual(readFileSync(backup),readFileSync(snapshot))
  assert.deepEqual(readFileSync(join(restored,fileId)),sample)
 }finally{server.kill();await exited;rmSync(dir,{recursive:true,force:true,maxRetries:3})}
})
