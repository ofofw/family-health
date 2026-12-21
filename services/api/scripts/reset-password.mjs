// 运维重置密码（DEC-033、AC-713）：node scripts/reset-password.mjs <手机号>（先 npm run build；与 npm start 一样依赖 dist/）
// 新密码从标准输入读一行（不走命令行参数或环境变量：那会进入 shell 历史与进程列表）。用法示例：
//   read -rs FH_PW && printf '%s\n' "$FH_PW" | node scripts/reset-password.mjs 13800000000 && unset FH_PW
// 成功时只输出「已重置 <手机号>」；该账号此前的会话全部失效，下次登录必须先修改密码。
import { createPool } from '../dist/db/pool.js';
import { getAccountByPhone, updatePassword } from '../dist/db/accounts.js';
import { revokeAllSessions } from '../dist/auth.js';
import { hashPassword } from '../dist/passwords.js';
import { normalizePhone } from '../dist/phones.js';
import { withTransaction } from '../dist/db/tx.js';

function fail(msg) {
  console.error(msg);
  process.exit(2);
}

const databaseUrl = process.env.DATABASE_URL ?? fail('缺少 DATABASE_URL');
const phone = normalizePhone(process.argv[2] ?? '');
if (!phone) fail('用法：node scripts/reset-password.mjs <手机号>（新密码从标准输入读入一行）');

async function readPasswordFromStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  return Buffer.concat(chunks).toString('utf8').split(/\r?\n/)[0] ?? '';
}

const password = await readPasswordFromStdin();
// 与契约 PasswordReset.newPassword 相同的口径：8~128 个码点且不得全是空白（DEC-035）
const length = [...password].length;
if (length < 8 || length > 128 || !/\S/.test(password)) fail('新密码不合法：须为 8~128 个字符且不能全是空白');

const pool = createPool(databaseUrl, 1);
try {
  const passwordHash = await hashPassword(password); // scrypt 在事务之外
  const done = await withTransaction(pool, async client => {
    const account = await getAccountByPhone(client, phone);
    if (!account) return false;
    await updatePassword(client, account.id, passwordHash, true);
    await revokeAllSessions(client, account.id); // 与密码写入同一事务
    return true;
  });
  if (!done) fail('账号不存在');
  console.log(`已重置 ${phone}`);
} finally {
  await pool.end();
}
