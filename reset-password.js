// Use: node reset-password.js owner@email.com NayaPassword123
const { DatabaseSync } = require('node:sqlite');
const crypto = require('node:crypto');
const path = require('node:path');
const [email, pass] = process.argv.slice(2);
if (!email || !pass || pass.length < 8) { console.log('Use: node reset-password.js email password(8+)'); process.exit(1); }
const db = new DatabaseSync(path.join(process.env.DATA_DIR || path.join(__dirname, 'data'), 'app.db'));
const salt = crypto.randomBytes(16).toString('hex');
const hash = salt + ':' + crypto.scryptSync(pass, salt, 64).toString('hex');
const r = db.prepare('UPDATE restaurants SET pass=? WHERE email=?').run(hash, email.toLowerCase());
if (r.changes) db.prepare('DELETE FROM sessions WHERE rid=(SELECT id FROM restaurants WHERE email=?)').run(email.toLowerCase());
console.log(r.changes ? 'Password badal gaya' : 'Email nahi mila');
