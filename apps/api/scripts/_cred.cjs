require('dotenv').config({ path: require('path').join(__dirname, '..', '..', '..', '.env') });
const pw = process.env.SEED_ADMIN_PASSWORD;
console.log('PW_SET=' + (!!pw) + ' len=' + (pw ? pw.length : 0));
(async () => {
  for (const email of ['admin@greenwood.com','teacher@greenwood.com','student@example.com','superadmin@platform.com','philemonmelabah0@gmail.com']) {
    let out;
    try {
      const res = await fetch('http://localhost:4000/api/v1/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email, password: pw }) });
      const j = await res.json().catch(() => ({}));
      out = `${res.status} ${j.message || (j.otpRequired ? 'otp-required' : (j.code || ''))}`;
    } catch (e) { out = 'ERR ' + e.message; }
    console.log(`LOGIN ${email} -> ${out}`);
  }
})();
