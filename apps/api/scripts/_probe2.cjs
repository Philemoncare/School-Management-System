require('dotenv').config({ path: require('path').join(__dirname, '../../../.env') });
const { PrismaClient } = require('@prisma/client');
const prisma = new PrismaClient();
(async () => {
  const roles = await prisma.userRole.findMany({ include:{ role:true, user:{select:{id:true,email:true,accountState:true,isActive:true}} } });
  console.log('all roles', roles.map(r=>({email:r.user?.email, role:r.role?.name, schoolId:r.schoolId, active:r.user?.isActive, state:r.user?.accountState})));
  const memberships = await prisma.schoolMembership.findMany({ include:{ user:{select:{email:true}}, school:{select:{code:true,name:true}} } });
  console.log('all memberships', memberships.map(m=>({email:m.user.email, school:m.school.code, status:m.status})));
  const allUsers = await prisma.user.findMany({ select:{id:true,email:true,accountState:true,isActive:true,firstName:true,lastName:true} });
  console.log('all users', allUsers);
  await prisma.$disconnect();
})().catch(e=>{console.error(e);process.exit(1)});
