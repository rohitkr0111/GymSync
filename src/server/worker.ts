import {retain} from './retention.ts'
import {transaction,demo} from './store.ts'
import {refreshReminders,ownerSummary} from './growth.ts'
import {local,active} from './core.ts'
import nodemailer from 'nodemailer'
const transport=demo?null:nodemailer.createTransport(process.env.SMTP_URL!)
export async function tick(){
 const pending=await transaction(db=>{
  for(const b of db.branches){
   const ctx={b,user:b.staff[0],...local(b),qr:'',branches:[b]}
   if(active(b,ctx.today)){refreshReminders(ctx);ownerSummary(ctx);retain(b,ctx.today,ctx.now)}
  }
  const now=Date.now()
  db.outbox=db.outbox.filter((x:any)=>x.expires>now&&!x.sent)
  db.sessions=db.sessions.filter((x:any)=>x.expires>now)
  db.codes=db.codes.filter((x:any)=>x.expires>now)
  db.requests=db.requests.filter((x:any)=>x.expires>now)
  const jobs=db.outbox.filter((x:any)=>x.attempts<4&&x.next<=now)
  for(const job of jobs){job.attempts++;job.next=now+30000*job.attempts}
  return jobs
 })
 for(const job of pending){
  try{
   if(!transport)continue
   await transport.sendMail({from:process.env.MAIL_FROM,to:job.to,subject:'Your GymSync verification code',text:'Code: '+job.code+'. Expires in ten minutes. Do not share it.',messageId:'<'+job.id+'@gymsync>'})
   await transaction(db=>{db.outbox=db.outbox.filter((x:any)=>x.id!==job.id)})
  }catch{console.error('Delivery failed',job.id,job.attempts)}
 }
}
do{await tick();if(process.argv.includes('--once'))break;await new Promise(r=>setTimeout(r,15000))}while(true)
