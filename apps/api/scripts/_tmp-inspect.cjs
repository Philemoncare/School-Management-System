const {PrismaClient}=require('@prisma/client');
const p=new PrismaClient();
(async()=>{
 const mig=await p.$queryRawUnsafe(`select migration_name, finished_at, rolled_back_at, logs from _prisma_migrations order by started_at desc limit 3`);
 console.log('MIG',mig);
 for (const t of ['grading_policies','grading_scales','grade_bands','assessments','assessment_components','subjects','subject_results','overall_results','report_cards','report_card_subject_snapshots','result_correction_requests']) {
   const cols=await p.$queryRawUnsafe(`select column_name from information_schema.columns where table_name=$1 order by ordinal_position`, t);
   console.log(t, cols.map(c=>c.column_name).join(','));
 }
 await p.$disconnect();
})().catch(e=>{console.error(e.message);process.exit(1)});
