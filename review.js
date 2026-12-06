// Review pending responses locally; this file is not served by the website.
const fs = require('node:fs');
const path = require('node:path');

const dataFile = process.env.RESPONSES_FILE || path.join(__dirname, '..', 'private-data', 'visitor-responses.json');
const [action, id] = process.argv.slice(2);
const records = fs.existsSync(dataFile) ? JSON.parse(fs.readFileSync(dataFile, 'utf8')) : [];

if (action === 'list') {
  for (const record of records.filter((item) => item.status === 'pending')) {
    process.stdout.write(`\n${record.id} | ${record.photo}\n${record.text}\n`);
  }
} else if (action === 'approve' && id) {
  const record = records.find((item) => item.id === id && item.status === 'pending');
  if (!record) throw new Error('Pending response not found');
  record.status = 'approved';
  fs.writeFileSync(dataFile, JSON.stringify(records, null, 2), { mode: 0o600 });
  process.stdout.write('Approved.\n');
} else {
  process.stderr.write('Use: node review.js list | approve <id>\n');
  process.exitCode = 1;
}
