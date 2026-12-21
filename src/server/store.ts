import {DatabaseSync} from 'node:sqlite'
import {MongoClient} from 'mongodb'
import {existsSync,mkdirSync} from 'node:fs'
import {resolve} from 'node:path'
import {assert} from './core.ts'

export const demo=process.env.NODE_ENV!=='production'&&(process.env.DEMO==='true'||(!process.env.MONGODB_URI&&process.env.DEMO!=='false'))
export const root=resolve(process.env.DATA_DIR||'.data')
mkdirSync(root,{recursive:true})
export function initial():any{return {schema:1,users:[],branches:[],sessions:[],codes:[],requests:[],files:[],outbox:[],policy:{days:14,warning:5,grace:0,codes:[],tiers:[{name:'Studio',fee:149900,days:30},{name:'Studio annual',fee:1499900,days:365}]}}}
const uri=process.env.MONGODB_URI
assert(demo||uri,'MONGODB_URI is required outside demo mode.')
let sql:DatabaseSync,mongo:MongoClient
if(uri){
 mongo=await new MongoClient(uri).connect()
 const rows=mongo.db().collection('records')
 await rows.createIndex({branch:1,kind:1,key:1},{unique:true})
 await rows.createIndex({branch:1,kind:1,mobile:1})
 await rows.createIndex({branch:1,kind:1,date:1})
 await rows.createIndex({branch:1,kind:1,jobKey:1},{unique:true,partialFilterExpression:{jobKey:{$type:'string'}}})
 await mongo.db().collection('state').createIndex({key:1},{unique:true})
 await rows.createIndex({branch:1,kind:1,receipt:1},{unique:true,partialFilterExpression:{receipt:{$type:'string'}}})
 await mongo.db().collection('state').updateOne({key:'main'},{$setOnInsert:{key:'main',rev:0}},{upsert:true})
}else{
 // Keep an existing database and its WAL together; do not silently start a new demo.
 const current=resolve(root,'gymsync.sqlite'),legacy=resolve(root,'setlane.sqlite')
 sql=new DatabaseSync(existsSync(current)||!existsSync(legacy)?current:legacy)
 sql.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=10000; CREATE TABLE IF NOT EXISTS state (k INTEGER PRIMARY KEY, data TEXT NOT NULL);')
}
export async function transaction<T>(fn:(db:any)=>T,read=false):Promise<T>{
 if(sql){
  sql.exec(read?'BEGIN':'BEGIN IMMEDIATE')
  try{const row:any=sql.prepare('SELECT data FROM state WHERE k=1').get(),db=row?JSON.parse(row.data):initial()
   const result=fn(db);if(!read)sql.prepare('INSERT OR REPLACE INTO state VALUES(1,?)').run(JSON.stringify(db));sql.exec('COMMIT');return result
  }catch(e){sql.exec('ROLLBACK');throw e}
 }
 // One revision coordinates cross-record business rules; Mongo retries conflicting commits.
 return mongo.withSession(session=>session.withTransaction(async()=>{
  const collection=mongo.db().collection('records'),state=mongo.db().collection('state')
  const head:any=await state.findOne({key:'main'},{session})
  const db=head.data?JSON.parse(head.data):initial(), byId=new Map(db.branches.map((b:any)=>[b.id,b]))
  const old=new Map<string,string>()
  for await(const row of collection.find({},{session,sort:{pos:1}})){
   const b:any=byId.get(row.branch); if(b)b[row.kind].push(JSON.parse(row.value));old.set(String(row._id),row.value)
  }
  const result=fn(db)
  if(!read){
   const bulk:any[]=[]
   const branches=db.branches.map((b:any)=>{
    const base={...b}
    for(const kind of Object.keys(b))if(Array.isArray(b[kind])&&kind!=='hours'){
     base[kind]=[]
     b[kind].forEach((x:any,pos:number)=>{
      const key=String(x.id??pos),_id=b.id+':'+kind+':'+key,value=JSON.stringify(x)
      if(old.get(_id)!==value)bulk.push({replaceOne:{filter:{_id},replacement:{_id,branch:b.id,kind,key,pos,value,mobile:x.mobile,date:x.date||x.day,jobKey:kind==='jobs'?x.key:null,receipt:kind==='payments'&&!x.legacy?x.receipt:null},upsert:true}})
      old.delete(_id)
     })
    }
    return base
   })
   for(const _id of old.keys())bulk.push({deleteOne:{filter:{_id}}})
   await state.updateOne({key:'main'},{$inc:{rev:1},$set:{data:JSON.stringify({...db,branches})}},{session})
   if(bulk.length)await collection.bulkWrite(bulk,{session})
  }
  return result
 }))
}
export async function close(){if(mongo)await mongo.close();else sql.close()}
