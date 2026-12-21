const {PrismaClient}=require('@prisma/client');
const p=new PrismaClient();
p.$queryRawUnsafe('select 1 as ok').then(r=>{console.log('DB OK',r);return p.$disconnect()}).catch(e=>{console.error('DB ERR',e.message); process.exit(1)});
