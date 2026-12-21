import {transaction,close,demo,initial,root} from './store.ts'
import {populate} from './service.ts'
import {assert} from './core.ts'
import {writeFileSync,readFileSync} from 'node:fs'
import {resolve} from 'node:path'
const [, ,op,arg]=process.argv
if(op==='backup'){
 const path=arg||resolve(root,'backup-'+Date.now()+'.json')
 await transaction(db=>{const files=db.files.map((f:any)=>[f.id,readFileSync(resolve(root,f.id)).toString('base64')]);writeFileSync(path,JSON.stringify({db:{...db,codes:[],requests:[],sessions:[],outbox:[]},files}),{flag:'wx',mode:0o600})},true)
 console.log(path)
}else await transaction(db=>{
 if(op==='restore'){
  assert(!db.users.length&&arg,'Restore only into an empty database.')
  const saved=JSON.parse(readFileSync(arg,'utf8'));assert(saved.db.schema===1,'Invalid backup.')
  for(const [key,value] of saved.files){assert(/^[a-f0-9-]{36}$/.test(key),'Invalid object key.');writeFileSync(resolve(root,key),Buffer.from(value,'base64'),{flag:'wx',mode:0o600})}
  Object.assign(db,saved.db)
 }else if(op==='reset'||op==='seed'){
  assert(demo,'Demo commands disabled.');if(op==='reset'){assert(arg==='--confirm','Use reset -- --confirm only for a disposable demo.');Object.assign(db,initial())}
  populate(db)
 }else assert(op==='migrate'&&db.schema===1,'Unsupported schema or command.')
 console.log(op,'schema',db.schema,'branches',db.branches.length)
})
await close()
