import bcrypt from 'bcryptjs';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { prisma } from '../src/db.js';
import type { Role } from '@prisma/client';
import { invalidateTenantCache } from '../src/auth/guards.js';

export async function makeApp(overrides: Record<string, string> = {}): Promise<FastifyInstance> {
  const config = loadConfig({ ...process.env, ...overrides });
  const app = await buildApp({ config, prisma, logger: false });
  await app.ready();
  return app;
}

export async function resetDb() {
  invalidateTenantCache();
  await prisma.$executeRawUnsafe(
    'TRUNCATE "PasswordReset", "SmsLedger", "SmsMessage", "LoginEvent", "WhatsAppTemplate", "Lead", "LeadForm", "TrackingClick", "TrackingLink", "ApiToken", "ChatMessage", "ChatMember", "ChatRoom", "PixKey", "FarewellMessage", "AffiliateCommission", "Invoice", "AnnouncementRead", "Announcement", "HelpArticle", "WaLink", "AuditLog", "AssignmentLog", "Appointment", "BookingPage", "Task", "Deal", "PipelineStage", "Pipeline", "CampaignContact", "Campaign", "ScheduledMessage", "AutomationLog", "AutomationRule", "KnowledgeArticle", "ChatFlow", "Rating", "TenantSetting", "Tag", "ClosingReason", "Team", "Message", "Ticket", "Contact", "QuickReply", "Queue", "RefreshToken", "Connection", "SystemSetting", "User", "Tenant", "Plan" RESTART IDENTITY CASCADE',
  );
}

export async function seedBasics() {
  const plan = await prisma.plan.create({
    data: { name: 'Básico', maxUsers: 2, maxConnections: 1, isPublic: true },
  });
  const platform = await prisma.tenant.create({ data: { name: 'Plataforma', planId: plan.id } });
  const acme = await prisma.tenant.create({ data: { name: 'Acme', planId: plan.id } });
  const other = await prisma.tenant.create({ data: { name: 'Outra', planId: plan.id } });
  const mk = (tenantId: number, email: string, role: Role, isActive = true) =>
    prisma.user.create({
      data: { tenantId, email, name: email.split('@')[0], role, isActive, passwordHash: bcrypt.hashSync('Senha#123', 4) },
    });
  const superUser = await mk(platform.id, 'super@whabixx.test', 'SUPER');
  const admin = await mk(acme.id, 'admin@acme.test', 'ADMIN');
  const agent = await mk(acme.id, 'agente@acme.test', 'AGENT');
  const otherAdmin = await mk(other.id, 'admin@outra.test', 'ADMIN');
  return { plan, platform, acme, other, superUser, admin, agent, otherAdmin };
}

export async function login(app: FastifyInstance, email: string, password = 'Senha#123') {
  const res = await app.inject({ method: 'POST', url: '/auth/login', payload: { email, password } });
  if (res.statusCode !== 200) throw new Error(`login falhou (${res.statusCode}): ${res.body}`);
  const body = res.json();
  return { token: body.accessToken as string, refreshToken: body.refreshToken as string, body };
}

export const bearer = (token: string) => ({ authorization: `Bearer ${token}` });
