const fs = require('node:fs');
const path = require('node:path');

function credentials() {
  const email = process.env.ROUTEEYE_TEST_EMAIL;
  const password = process.env.ROUTEEYE_TEST_PASSWORD;
  if (email && password) return { email, password };
  const file = path.resolve(__dirname, '../../load/.local/credentials.json');
  if (!fs.existsSync(file)) throw new Error('Set ROUTEEYE_TEST_EMAIL and ROUTEEYE_TEST_PASSWORD, or create test/load/.local/credentials.json.');
  const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
  if (!saved.email || !saved.password) throw new Error('The local credential file needs email and password fields.');
  return saved;
}

module.exports = { credentials };
