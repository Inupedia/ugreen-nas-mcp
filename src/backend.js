import { deviceHome } from './settings.js';
import { createSdkBackend } from './sdk-backend.js';
import { createUnc } from './unc.js';

export function selectedBackend() {
  const value = (process.env.UGREEN_MCP_BACKEND ?? 'sdk').trim().toLowerCase();
  if (value !== 'sdk' && value !== 'unc') {
    throw new Error('UGREEN_MCP_BACKEND must be sdk or unc.');
  }
  return value;
}

export function createBackend(homeFor = deviceHome, sdkOptions) {
  return selectedBackend() === 'unc' ? createUnc(homeFor) : createSdkBackend(homeFor, sdkOptions);
}
