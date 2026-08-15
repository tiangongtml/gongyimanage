const bcrypt = require('bcryptjs');
const { Pool } = require('pg');

const pool = new Pool({
  host: 'postgres',
  port: 5432,
  database: 'mfg_db',
  user: 'mfg_user',
  password: 'mfg_pass_2024',
});

async function resetPasswords() {
  const hash = bcrypt.hashSync('admin123', 10);
  console.log('Generated hash:', hash);
  
  await pool.query(
    "UPDATE users SET password_hash=$1 WHERE username IN ('admin','user1')",
    [hash]
  );
  
  const result = await pool.query('SELECT username, role, is_active FROM users');
  console.log('Users:', result.rows);
  
  // Verify
  const userRes = await pool.query("SELECT password_hash FROM users WHERE username='admin'");
  const stored = userRes.rows[0].password_hash;
  const valid = bcrypt.compareSync('admin123', stored);
  console.log('Verification (should be true):', valid);
  
  await pool.end();
}

resetPasswords().catch(console.error);
