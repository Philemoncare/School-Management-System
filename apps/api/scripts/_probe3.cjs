require('dotenv').config({ path: require('path').join(__dirname, '../../../.env') });
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
(async () => {
  const invoices = await prisma.platformInvoice.findMany({ include:{school:{select:{code:true}}} });
  console.log('invoices', invoices.map(i=>({id:i.id, school:i.school.code, num:i.invoiceNumber, status:i.status, total:i.total, totalPesewas:i.totalPesewas, paid:i.paidPesewas, desc:i.description})));
  const payments = await prisma.platformPayment.findMany({ include:{school:{select:{code:true}}} });
  console.log('payments', payments.map(p=>({id:p.id, school:p.school.code, ref:p.paymentReference, status:p.status, mode:p.mode, amount:p.amountPesewas, invoice:p.invoiceId})));
  const plans = await prisma.subscriptionPlan.findMany({ include:{pricing:true} });
  console.log('plans', JSON.stringify(plans.map(p=>({id:p.id,name:p.name,code:p.code,status:p.status,pricing:p.pricing.map(pr=>({id:pr.id,amount:pr.amount,amountPesewas:pr.amountPesewas,interval:pr.interval,currency:pr.currency,isActive:pr.isActive}))})),null,2));
  await prisma.$disconnect();
})().catch(e=>{console.error(e);process.exit(1)});
