import { createHash } from 'node:crypto';
import { createReadStream, readFileSync } from 'node:fs';

export const baselineVersion = '0.1.117';
export const versionPattern = /^\d{1,6}\.\d{1,6}\.\d{1,6}$/;
export const releaseApi = 'https://api.ugnas.com/api/system/v1/sa/unc/releases/latest';
export const releaseCdn = 'https://file1-cn.ugnas.com/nas-cli';
export const baselineChecksums = {
  'darwin-amd64': 'ff4832d6e9c6f652f63c36cd142cd05d85c637c6f42c26ea0192575f0c2c32e3',
  'darwin-arm64': '9b67b022fce8427f43d3729315f248b930aaee6afaa3c474bef51b6f4bd97737',
  'linux-amd64': 'ec61f9055b6137627b8efc55fc3779a753cfc21ddc86e5cc42858cfbf5c55686',
  'linux-arm64': '8ecebdebee7c5ebe231e61aa237518a67ce6e86433acb228eb498f8f2ea80520',
  'windows-amd64': '1c026985a8e27061b721c5be3827f59ae7511bc07d5f148e7e177237eb55b05e',
  'windows-arm64': '96abc9582acb321a557cddc055d85565af2522529f765658fd7d7daa8455d6a7',
};

export const receiptPath = binary => binary + '.mcp-qualified.json';

export async function sha256File(file) {
  const digest = createHash('sha256');
  for await (const chunk of createReadStream(file)) digest.update(chunk);
  return digest.digest('hex');
}

let contract;
export function contractFingerprint() {
  if (contract) return contract;
  const digest = createHash('sha256');
  for (const file of ['./catalog.js', './configuration.js', './unc.js', '../scripts/verify-unc.js']) {
    // Source archives may be checked out with CRLF on Windows.
    digest.update(readFileSync(new URL(file, import.meta.url), 'utf8').replace(/\r\n/g, '\n')).update('\u0000');
  }
  contract = digest.digest('hex');
  return contract;
}

export async function qualified(binary, version) {
  if (!versionPattern.test(version)) return false;
  if (version === baselineVersion) return true;
  try {
    const receipts = JSON.parse(readFileSync(receiptPath(binary), 'utf8'));
    const candidates = receipts.filter(entry => entry.version === version && entry.contract === contractFingerprint());
    if (candidates.length === 0) return false;
    const currentDigest = await sha256File(binary);
    return candidates.some(entry => entry.sha256 === currentDigest);
  } catch {
    return false;
  }
}
