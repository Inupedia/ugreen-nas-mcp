import { createHash } from 'node:crypto';
import { createReadStream, readFileSync } from 'node:fs';

export const baselineVersion = '0.1.61';
export const versionPattern = /^\d{1,6}\.\d{1,6}\.\d{1,6}$/;
export const releaseApi = 'https://api.ugnas.com/api/system/v1/sa/unc/releases/latest';
export const releaseCdn = 'https://file1-cn.ugnas.com/nas-cli';
export const baselineChecksums = {
  'darwin-amd64': 'eed7a02782d868fd9ff9533711ad00f369b2f0f0fd1ebb4ba9e113be1b5a0a28',
  'darwin-arm64': '6da5570f2fa23d4f0f5d3f1434e38d3c399e7c52f40325ac985f9ab4d31dcb91',
  'linux-amd64': '81953945b310dbfa3f748c2fe7d1d4f5424754c967fd2dd5d377f72921eff8d5',
  'linux-arm64': 'bd6c2185c854cec65cd704cac7f79bdb9229b9c00e30fd9d0db492496948b77b',
  'windows-amd64': '392aed492b19263a4e4b1a861d056f73b183e137d35f381735f4ddebe8b1b8e4',
  'windows-arm64': 'a7d98453ffda2deb011c0c3068565b5a648d3d1609d559ae76503475ffce696c',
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
  for (const file of ['./catalog.js', './unc.js', '../scripts/verify-unc.js']) {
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
