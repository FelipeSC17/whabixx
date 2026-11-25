import bcrypt from 'bcryptjs';
import { PrismaClient } from '@prisma/client';

// Cria o plano padrão, a empresa da plataforma e o super admin.
// Credenciais vêm de SEED_SUPER_EMAIL / SEED_SUPER_PASSWORD (veja .env).
const prisma = new PrismaClient();

async function main() {
  const email = (process.env.SEED_SUPER_EMAIL ?? '').toLowerCase();
  const password = process.env.SEED_SUPER_PASSWORD ?? '';
  if (!email || password.length < 8) {
    throw new Error('Defina SEED_SUPER_EMAIL e SEED_SUPER_PASSWORD (mín. 8 caracteres) no .env');
  }
  if (await prisma.user.findUnique({ where: { email } })) {
    console.log('Seed já aplicado: super admin existe.');
    return;
  }
  const plan =
    (await prisma.plan.findFirst({ where: { name: 'Inicial' } })) ??
    (await prisma.plan.create({ data: { name: 'Inicial', maxUsers: 3, maxConnections: 1, isPublic: true } }));
  await prisma.tenant.create({
    data: {
      name: 'Whabixx',
      planId: plan.id,
      users: {
        create: { name: 'Administrador', email, role: 'SUPER', passwordHash: await bcrypt.hash(password, 10) },
      },
    },
  });
  console.log(`Seed aplicado: plano "${plan.name}" e super admin ${email}.`);
}

main().finally(() => prisma.$disconnect());
