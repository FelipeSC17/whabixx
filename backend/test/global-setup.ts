import { execSync } from 'node:child_process';

// Garante que as tabelas existam no banco de teste (não apaga nada).
// Cada teste limpa os próprios dados com resetDb() (TRUNCATE).
export default function setup() {
  const url = 'postgresql://whabixx:whabixx_dev@127.0.0.1:5544/whabixx_test';
  if (!url.includes('whabixx_test')) throw new Error('Recusando: DATABASE_URL de teste inválida');
  execSync('npx prisma db push --skip-generate', {
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL: url },
  });
}
