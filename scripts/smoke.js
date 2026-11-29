import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { mcpUrl } from '../src/configuration.js';

async function smoke() {
  const endpoint = mcpUrl(process.env.UGREEN_MCP_PUBLIC_URL || 'http://127.0.0.1:3789/mcp');
  const key = process.env.UGREEN_MCP_KEY;
  if (!/^[A-Za-z0-9_-]{43}$/.test(key ?? '')) throw new Error('Set UGREEN_MCP_KEY to an issued client key.');
  const client = new Client({ name: 'ugreen-nas-mcp-smoke', version: '0.1.0' });
  const toolArguments = process.argv[2] ? { device: process.argv[2] } : {};
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(endpoint), {
      requestInit: { headers: { Authorization: 'Bearer ' + key } },
      fetch: (url, init) => fetch(url, { ...init, redirect: 'error' }),
    }));
    const { tools } = await client.listTools();
    const devices = await client.callTool({ name: 'nas_devices' });
    if (devices.isError) throw new Error('Device discovery failed.');
    const list = JSON.parse(devices.content[0].text);
    console.log('MCP initialized. ' + tools.length + ' tools available. ' + list.length + ' assigned devices.');
    if (!toolArguments.device) return;
    const device = list.find(item => item.id === toolArguments.device && item.available);
    if (!device) throw new Error('The specified device is not available.');
    const tool = ['nas_ctl_os_identity', 'nas_taskmgr_overview'].find(name => device.allowedTools.includes(name));
    if (!tool) throw new Error('Grant a default read-only identity or overview tool first.');
    const result = await client.callTool({ name: tool, arguments: toolArguments });
    if (result.isError) {
      const error = JSON.parse(result.content[0].text);
      throw new Error(tool + ' failed: ' + error.code + ' ' + error.message);
    }
    console.log(tool + ' returned successfully from the configured NAS.');
  } finally { await client.close(); }
}
smoke().catch(error => { console.error(error.message); process.exitCode = 1; });
