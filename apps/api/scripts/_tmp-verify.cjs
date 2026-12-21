const {PrismaClient}=require('@prisma/client');
const p=new PrismaClient();
(async()=>{
 const m=await p.gradingPolicy.count(); console.log('policies',m);
 const cols=await p.$queryRawUnsafe(`select column_name from information_schema.columns where table_name='grading_policies' order by ordinal_position`);
 console.log(cols.map(c=>c.column_name).join(','));
 const en=await p.$queryRawUnsafe(`select e.enumlabel from pg_enum e join pg_type t on t.oid=e.enumtypid where t.typname='ResultStatus' order by e.enumsortorder`);
 console.log(en.map(x=>x.enumlabel));
 await p.$disconnect();
})().catch(e=>{console.error(e.message);process.exit(1)});
