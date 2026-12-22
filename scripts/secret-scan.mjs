import fs from 'fs';
import path from 'path';

const ROOT = process.cwd();
const IGNORE_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'coverage', '.playwright-cli']);
const IGNORE_FILES = new Set(['firebase-applet-config.json', 'package-lock.json']);

const PATTERNS = [
  { name: 'Private Key Block', regex: /-----BEGIN (RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
  { name: 'Service Account Private Key Field', regex: /"private_key"\s*:\s*"-----BEGIN/ },
  { name: 'GitHub Token', regex: /gh[pousr]_[A-Za-z0-9_]{36,}/ },
  { name: 'AWS Access Key', regex: /AKIA[0-9A-Z]{16}/ },
  { name: 'Stripe Secret Key', regex: /sk_(live|test)_[A-Za-z0-9]{20,}/ },
  { name: 'Mercado Pago Production Token', regex: /APP_USR-[0-9]{8,}-[0-9]{6}-[a-f0-9]{20,}-[0-9]+/ },
  { name: 'Supabase Service Role JWT', regex: /eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9\.[A-Za-z0-9_-]{30,}\.[A-Za-z0-9_-]{20,}/ },
];

const findings = [];

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORE_DIRS.has(entry.name)) continue;
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(fullPath);
      continue;
    }
    if (IGNORE_FILES.has(entry.name)) continue;
    if (entry.name.startsWith('.env') && entry.name !== '.env.example') {
      findings.push({ file: path.relative(ROOT, fullPath), rule: 'Committed .env file' });
      continue;
    }
    const stat = fs.statSync(fullPath);
    if (stat.size > 1_000_000) continue;
    const ext = path.extname(entry.name).toLowerCase();
    if (['.jpg', '.jpeg', '.png', '.webp', '.ico', '.pdf', '.woff2'].includes(ext)) continue;

    const content = fs.readFileSync(fullPath, 'utf8');
    for (const pattern of PATTERNS) {
      if (pattern.regex.test(content)) {
        findings.push({ file: path.relative(ROOT, fullPath), rule: pattern.name });
      }
    }
  }
}

walk(ROOT);

if (findings.length > 0) {
  console.error('Secret scanner detected potential leaks:');
  for (const f of findings) {
    console.error(` - ${f.rule}: ${f.file}`);
  }
  process.exit(1);
}

console.log('Secret scan passed: zero secrets detected.');
