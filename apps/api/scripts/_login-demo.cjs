require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '..', '.env') });
const crypto = require('crypto');
const { PrismaClient } = require('@prisma/client');
const p = new PrismaClient();
const BASE = 'http://localhost:4000/api/v1';
const PW = process.env.SEED_ADMIN_PASSWORD;
function recoverOtp(userId, hash){for(let i=0;i<100000;i++){const c=String(i).padStart(5,'0');if(crypto.createHash('sha256').update(`LOGIN:${userId}:${c}`).digest('hex')===hash)return c;}return null;}
async function post(path, body, tok, sid){const res=await fetch(BASE+path,{method:'POST',headers:Object.assign({'content-type':'application/json'},tok&&{Authorization:'Bearer '+tok},sid&&{'x-school-id':sid}),body:JSON.stringify(body)});let j={};try{j=await res.json()}catch{}return{status:res.status,j};}
async function get(path, tok, sid){const res=await fetch(BASE+path,{headers:{Authorization:'Bearer '+tok,'x-school-id':sid||''}});let j=null;try{j=await res.json()}catch{}return{status:res.status,j};}
(async()=>{
  const GREENWOOD='3b54b802-d46b-4fd8-85de-892030c9ff83';
  const roles=[['admin@greenwood.com','SCHOOL_ADMIN','/dashboard'],['teacher@greenwood.com','TEACHER','/teacher/dashboard'],['student@example.com','STUDENT','/student/dashboard']];
  for(const [email,expectRole,landing] of roles){
    const step1=await post('/auth/login',{email,password:PW});
    const otpToken=step1.j && (step1.j.otp_token || (step1.j.data&&step1.j.data.otp_token));
    const u=await p.user.findUnique({where:{email},select:{id:true}});
    const t=await p.emailVerificationToken.findFirst({where:{userId:u.id},orderBy:{expiresAt:'desc'},select:{tokenHash:true}});
    const code=t?recoverOtp(u.id,t.tokenHash):null;
    let token=null;
    if(otpToken&&code){const fin=await post('/auth/login/otp',{otpToken,code});token=fin.j&&(fin.j.access_token||(fin.j.data&&fin.j.data.access_token));}
    const me=token?await get('/auth/me',token,GREENWOOD):{status:'no-token',j:{}};
    const lib=token?await get('/teaching-content/documents?page=1&limit=20&status=ACTIVE',token,GREENWOOD):{status:'no-token',j:{}};
    const sampleCount=lib.j&&lib.j.items?lib.j.items.filter(d=>/^Sample/.test(d.title||'')).length:0;
    console.log(`${expectRole} | step1=${step1.status} otp=${!!otpToken} recovered=${!!code} token=${token?'yes':'NO'} | /auth/me=${me.status} | landing=${landing} | library=${lib.status} sampleRows=${sampleCount}`);
  }
  await p.$disconnect();
})().catch(async e=>{console.log('ERR '+e.message);await p.$disconnect().catch(()=>{});});
