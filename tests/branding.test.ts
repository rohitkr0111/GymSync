import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {existsSync,mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import bcrypt from 'bcryptjs'

test('GymSync upgrades seeded logins in place without replacing custom credentials or receipts',async t=>{
 const dir=mkdtempSync(join(tmpdir(),'gymsync-upgrade-'))
 const previous=process.env
 process.env={...previous,DATA_DIR:dir,DEMO:'true',NODE_ENV:'test',MONGODB_URI:''}
 t.after(()=>{process.env=previous;rmSync(dir,{recursive:true,force:true})})
 new DatabaseSync(join(dir,'setlane.sqlite')).close()
 const {transaction,close}=await import('../src/server/store.ts')
 try{
  const {populate}=await import('../src/server/service.ts')
  const {auth,identify}=await import('../src/server/auth.ts')
  const hash=bcrypt.hashSync('Setlane-demo-2026',4)
  const custom={id:'registered',email:'helper@gymsync.test',hash}
  const ownerId=await transaction(db=>{
   populate(db)
   const b=db.branches[0]
   assert.equal(db.users[0].email,'owner@gymsync.test')
   assert.equal(b.payments[0].receipt,'GS-00001')
   for(const user of db.users){
    user.email=user.email.replace('@gymsync.test','@setlane.test')
    user.hash=user.role==='trainer'?bcrypt.hashSync('My custom credential',4):hash
   }
   for(const grant of b.staff)grant.email=grant.email.replace('@gymsync.test','@setlane.test')
   b.payments[0].receipt='SL-00001'
   db.users.push(custom)
   return db.users[0].id
  })
  await transaction(populate)
  await transaction(db=>{
   const b=db.branches[0]
   assert.equal(b.staff.find((s:any)=>s.id===ownerId).email,'owner@gymsync.test')
   assert.equal(b.payments[0].receipt,'SL-00001')
   assert.deepEqual(db.users.at(-1),custom)
   assert.equal(db.users.find((u:any)=>u.role==='helper').email,'helper@setlane.test')
   const before=structuredClone(db)
   populate(db)
   assert.deepEqual(db,before)
   const login=(email:string,password:string)=>auth(db,'login',{email,password},identify(db,''),'')
   assert.ok(login('owner@gymsync.test','GymSync-demo-2026').challenge)
   assert.ok(login('trainer@gymsync.test','My custom credential').sid)
  },true)
  assert.equal(existsSync(join(dir,'gymsync.sqlite')),false)
 }finally{await close()}
})
