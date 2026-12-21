import bcrypt from 'bcryptjs'
import {id,emptyBranch,local,starterPlans,roles,addDays} from './core.ts'
import {admit,postPayment} from './ledger.ts'
export const demoPassword='GymSync-demo-2026'
const demoAccounts={owner:'Vikram Singh',manager:'Rhea Shah',reception:'Ravi Jain',trainer:'Meera Das',helper:'Kabir Roy',operator:'Platform Admin',empty:'Aditi Joshi'}

// Only upgrade the original demo identities, never registrations or custom passwords.
function updateDemoIdentities(db:any){
 const hashes=new Map<string,string>()
 for(const role of Object.keys(demoAccounts)){
  const previous=role+'@setlane.test',email=role+'@gymsync.test'
  const account=db.users.find((u:any)=>u.demo===true&&u.email===previous)
  if(!account||db.users.some((u:any)=>u.email===email))continue
  account.email=email
  if(!hashes.has(account.hash)){
   const isDefault=bcrypt.compareSync('Setlane-demo-2026',account.hash)
   hashes.set(account.hash,isDefault?bcrypt.hashSync(demoPassword,10):account.hash)
  }
  account.hash=hashes.get(account.hash)
  for(const b of db.branches){
   for(const grant of b.staff)if(grant.id===account.id&&grant.email===previous)grant.email=email
  }
 }
}
export function seed(db:any){
 if(db.users.length){updateDemoIdentities(db);return}
 const hash=bcrypt.hashSync(demoPassword,10)
 const b=emptyBranch('Atlas Club')
 Object.assign(b,{city:'Bhopal',address:'MP Nagar, Zone II',phone:'9000000026',email:'desk@atlas.example',demoDate:'2026-12-27',org:id(),subscription:{status:'trial',until:'2027-01-10'},upi:{enabled:true,handle:'atlas@example',name:'Atlas Club'},plans:starterPlans.map(p=>({...p,id:id()})),demo:true})
 db.branches.push(b)
 for(const [role,name] of Object.entries(demoAccounts)){
  const u:any={id:id(),name,email:role+'@gymsync.test',hash,org:role==='empty'||role==='operator'?id():b.org,role:role==='empty'?'owner':role,version:0,demo:true}
  db.users.push(u);if(u.org===b.org)b.staff.push({id:u.id,name,email:u.email,role,active:true,permissions:roles[role],phone:''})
 }
 const owner=b.staff[0],trainer=b.staff[3]
 const ctx:any={b,user:owner,...local(b),qr:'',branches:[b]}
 const first='Asha Aarav Kavya Arjun Neha Rohan Tara Dev Priya Kabir Ishita Rahul Nisha Aditya Maya Karan Sneha Ankit Diya Harsh Ananya Aman Riya Raj Mehul Simran Ritika Ved'.split(' ')
 const last='Rao Sharma Mehta Verma Patel Singh Kapoor Mishra Nair Soni Shah Joshi Gupta Malhotra Yadav Bansal'.split(' ')
 const amounts=[9600,13200,8100,15600,11800,14400,18450]
 for(let i=0;i<148;i++){
  const joined=addDays(ctx.today,i<4?0:-10-i%81)
  const {memberId}=admit(ctx,{name:first[i%first.length]+' '+last[(i+Math.floor(i/first.length))%last.length],mobile:String(9000000001+i),joined,seed:true,whatsapp:true,trainerId:i<18?trainer.id:'',birth:i===11?'1998-12-27':''})
  const m=b.members.at(-1);if(!i)m.pinHash=bcrypt.hashSync('2468',10)
  if(i>=146)continue
  const plan=b.plans[!i?1:i%4],end=addDays(ctx.today,i>=139?-i+138:i>=128?i-127:!i?89:9+i%Math.min(20,plan.days-10)),start=addDays(end,1-plan.days)
  const term={...plan,id:id(),memberId,trainerId:m.trainerId,planId:plan.id,billId:id(),start,end,sold:joined,freezes:[]}
  if(i>=134&&i<139)Object.assign(term,{frozenFrom:ctx.today,frozenUntil:addDays(ctx.today,3)})
  b.terms.push(term)
  const total=plan.fee+plan.joining
  const date=i<4?ctx.today:addDays(ctx.today,-110)
  const bill={id:term.billId,memberId,termId:term.id,category:'Gym',title:term.name,date,start,end,fee:plan.fee,joining:plan.joining,discount:0,tax:0,total}
  b.bills.push(bill)
  const due=i===0?100000:i===1?120000:i<14?100000:0
  const collected=total-due
  if(collected>0){
   let day=date
   if(i<4)amounts[6]-=collected/100
   else if(i>13){
    const k=amounts.findIndex(x=>x>=collected/100)
    if(k>=0){day=addDays(ctx.today,k-6);amounts[k]-=collected/100}
   }
   postPayment({...ctx,time:String(9+i%8).padStart(2,'0')+':'+String(i%60).padStart(2,'0')},bill,{amount:collected,date:day,method:i%3===0?'Cash':'UPI'})
  }
 }
 amounts.forEach((v,k)=>{
  if(!v)return
  const date=addDays(ctx.today,k-6)
  const bill={id:id(),memberId:b.members[k+20].id,title:'Training accessories',category:'Shop',fee:v*100,joining:0,discount:0,tax:0,total:v*100,date}
  b.bills.push(bill);postPayment(ctx,bill,{amount:v*100,method:'Card',date})
 })
 for(let i=0;i<42;i++){
  const m=b.members[(42-i)%42],minutes=390+Math.floor(i*15.7)
  b.visits.push({id:id(),memberId:m.id,date:ctx.today,time:String(Math.floor(minutes/60)).padStart(2,'0')+':'+String(minutes%60).padStart(2,'0'),source:i%3?'Desk':'QR',actor:owner.name,out:i<35?'17:20':'',void:false})
 }
 for(let i=0;i<2;i++)b.claims.push({id:id(),memberId:b.members[i].id,billId:b.bills[i].id,date:ctx.today,time:'16:2'+i,amount:100000,reference:'DEMO2712'+i,payee:{...b.upi},status:'pending'})
 return b
}
