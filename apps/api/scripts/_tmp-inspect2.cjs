const {PrismaClient}=require('@prisma/client');
const p=new PrismaClient();
(async()=>{
 for (const t of ['grading_policies','grading_scales','assessments','student_assessment_scores','enrollments','term','terms','class_subjects','report_cards','report_card_templates']) {
   const cols=await p.$queryRawUnsafe(`select column_name from information_schema.columns where table_name=$1 order by ordinal_position`, t);
   console.log(t, cols.map(c=>c.column_name).join(','));
 }
 const en=await p.$queryRawUnsafe(`select enum_type, enumlabel from pg_enum e join pg_type t on t.oid=e.enumtypid where t.typname='ResultStatus' order by e.enumsortorder`);
 console.log('ResultStatus', en);
 await p.$disconnect();
})().catch(e=>{console.error(e.message);process.exit(1)});
