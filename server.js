// Local prototype server. Private submissions live outside the public site folder.
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const siteDirectory = __dirname;
const dataFile = process.env.RESPONSES_FILE || path.join(__dirname, '..', 'private-data', 'visitor-responses.json');
const port = Number(process.env.PORT || 8765);
const photos = new Set([
  'assets/plaza.jpg',
  'assets/IMG_0555.jpg',
  'assets/IMG_5920.jpg',
  'assets/IMG_6162.jpg',
  'assets/IMG_4655.JPEG',
  'assets/IMG_6190.jpg'
]);
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.jpg': 'image/jpeg',
  '.JPEG': 'image/jpeg',
  '.woff2': 'font/woff2'
};

function sendJson(response, status, data) {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  response.end(JSON.stringify(data));
}

function readRecords() {
  if (!fs.existsSync(dataFile)) return [];
  return JSON.parse(fs.readFileSync(dataFile, 'utf8'));
}

function writeRecords(records) {
  fs.mkdirSync(path.dirname(dataFile), { recursive: true, mode: 0o700 });
  const temporary = `${dataFile}.${process.pid}.tmp`;
  fs.writeFileSync(temporary, JSON.stringify(records, null, 2), { mode: 0o600 });
  fs.renameSync(temporary, dataFile);
}

async function readBody(request) {
  let body = '';
  for await (const chunk of request) {
    body += chunk;
    if (body.length > 10000) throw new Error('Request too large');
  }
  return JSON.parse(body);
}

function sameOrigin(request) {
  if (!request.headers.origin) return true;
  try {
    return new URL(request.headers.origin).host === request.headers.host;
  } catch {
    return false;
  }
}

async function handleApi(request, response, url) {
  if (request.method === 'GET' && url.pathname === '/api/responses') {
    const photo = url.searchParams.get('photo');
    if (!photos.has(photo)) return sendJson(response, 400, { error: 'Unknown photo' });
    const approved = readRecords()
      .filter((record) => record.photo === photo && record.status === 'approved')
      .map((record) => ({ source: 'Human', text: record.text }));
    return sendJson(response, 200, approved);
  }

  if (!sameOrigin(request)) return sendJson(response, 403, { error: 'Invalid origin' });
  if (request.method === 'POST' && url.pathname === '/api/submissions') {
    if (request.headers['content-type'] !== 'application/json') {
      return sendJson(response, 415, { error: 'Expected JSON' });
    }
    const input = await readBody(request);
    const photo = input.photo;
    const text = typeof input.text === 'string' ? input.text.trim() : '';
    if (!photos.has(photo) || text.length < 1 || text.length > 3000) {
      return sendJson(response, 400, { error: 'Invalid response' });
    }
    const token = crypto.randomBytes(24).toString('hex');
    const record = {
      id: crypto.randomUUID(),
      photo,
      text,
      status: 'pending',
      tokenHash: crypto.createHash('sha256').update(token).digest('hex'),
      createdAt: new Date().toISOString()
    };
    const records = readRecords();
    records.push(record);
    writeRecords(records);
    return sendJson(response, 201, { id: record.id, token });
  }

  const match = url.pathname.match(/^\/api\/submissions\/([0-9a-f-]+)$/);
  if (request.method === 'DELETE' && match) {
    const input = await readBody(request);
    const records = readRecords();
    const index = records.findIndex((record) => record.id === match[1]);
    const tokenHash = crypto.createHash('sha256').update(String(input.token || '')).digest('hex');
    if (index < 0 || records[index].tokenHash !== tokenHash) {
      return sendJson(response, 404, { error: 'Submission not found' });
    }
    records.splice(index, 1);
    writeRecords(records);
    return sendJson(response, 200, { removed: true });
  }

  return sendJson(response, 404, { error: 'Not found' });
}

function serveFile(response, pathname) {
  const requested = pathname === '/' ? '/index.html' : pathname;
  const file = path.resolve(siteDirectory, `.${requested}`);
  if (!file.startsWith(`${siteDirectory}${path.sep}`) || !types[path.extname(file)] ||
      ['server.js', 'review.js'].includes(path.basename(file))) {
    response.writeHead(404).end();
    return;
  }
  fs.createReadStream(file)
    .on('error', () => response.writeHead(404).end())
    .on('open', () => response.writeHead(200, { 'Content-Type': types[path.extname(file)] }))
    .pipe(response);
}

http.createServer((request, response) => {
  let url;
  try {
    url = new URL(request.url, `http://${request.headers.host}`);
  } catch {
    response.writeHead(400).end();
    return;
  }
  if (url.pathname.startsWith('/api/')) {
    handleApi(request, response, url).catch(() => sendJson(response, 400, { error: 'Invalid request' }));
  } else if (request.method === 'GET') {
    serveFile(response, url.pathname);
  } else {
    response.writeHead(405).end();
  }
}).listen(port, '127.0.0.1', () => {
  process.stdout.write(`Local prototype: http://127.0.0.1:${port}/\n`);
});
