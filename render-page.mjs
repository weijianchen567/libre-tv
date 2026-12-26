import { readFile } from 'node:fs/promises';
import crypto from 'node:crypto';

function passwordHash(password) {
  return password === '' ? '' : crypto.createHash('sha256').update(password).digest('hex');
}

export function createPageRenderer({ password, adminpassword }) {
  // The server loads both passwords once at startup.
  const userHash = passwordHash(password);
  const adminHash = passwordHash(adminpassword);

  return async function renderPage(filePath) {
    let content = await readFile(filePath, 'utf8');
    if (userHash) content = content.replace('{{PASSWORD}}', userHash);
    if (adminHash) content = content.replace('{{ADMINPASSWORD}}', adminHash);
    return content;
  };
}
