import childProcess from 'node:child_process';
import { appendFileSync, readFileSync } from 'node:fs';
import { syncBuiltinESMExports } from 'node:module';

async function runFixture() {
  const { existsSync, rmSync, writeFileSync } = await import('node:fs');
  const args = process.argv.slice(1);
  const [group, command] = args;
  const argAfter = flag => {
    const index = args.indexOf(flag);
    return index >= 0 ? args[index + 1] : undefined;
  };
  let output;
  if (group === 'version') {
    output = { version: process.env.FIXTURE_UNC_VERSION };
  } else if (group === 'auth' && command === 'login') {
    const hasTarget = Boolean(argAfter('--host') || argAfter('--uglink-id'));
    output = { success: hasTarget && argAfter('--token') === 'ugpoa_v1.TestFixture' };
    if (output.success) rmSync(process.env.FIXTURE_UNC_EXPIRED, { force: true });
  } else if (group === 'auth' && command === 'logout') {
    writeFileSync(process.env.FIXTURE_UNC_EXPIRED, '', 'utf8');
    console.log('[OK] All authentication info cleared');
    return;
  } else if (group === 'auth' && command === 'status') {
    output = { authenticated: !existsSync(process.env.FIXTURE_UNC_EXPIRED) };
  } else if (group === 'ctl' && command === 'os') {
    output = existsSync(process.env.FIXTURE_UNC_EXPIRED)
      ? { success: false, error: 'invalid token' }
      : { success: true, model: 'fixture', ...(process.env.UNC_LANG && { lang: process.env.UNC_LANG }) };
  } else {
    output = { success: false, error: 'unexpected fixture command' };
  }
  console.log(JSON.stringify(output));
}

// Run the fixture through real child process pipes on all three CI platforms.
const spawn = childProcess.spawn;
childProcess.spawn = (file, args, options) => {
  if (file !== process.env.UGREEN_MCP_UNC_BIN) return spawn(file, args, options);
  const version = readFileSync(file, 'utf8');
  appendFileSync(process.env.FIXTURE_UNC_LOG, args.slice(0, 2).join(' ') + '\n', 'utf8');
  return spawn(process.execPath, ['--eval', `(${runFixture})()`, '--', ...args], { ...options,
    env: { ...options.env, FIXTURE_UNC_VERSION: version, FIXTURE_UNC_EXPIRED: process.env.FIXTURE_UNC_EXPIRED } });
};
syncBuiltinESMExports();
