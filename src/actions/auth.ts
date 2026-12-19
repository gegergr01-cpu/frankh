'use server';

import prisma from '@/lib/prisma';
import { revalidatePath } from 'next/cache';
import { checkRateLimit, getClientIp } from '@/lib/rateLimit';
import {
  clearSessionCookie,
  getSessionFromCookies,
  hashPassword,
  setSessionCookie,
  verifyPassword,
} from '@/lib/session';

export async function loginUser(formData: FormData) {
  const ip = await getClientIp();
  const rl = await checkRateLimit(`login_${ip}`, 5, 300); // 5 attempts per 5 mins
  if (!rl.success) {
    return { error: 'Demasiadas tentativas de início de sessão. Por favor, aguarde 5 minutos.' };
  }

  const email = String(formData.get('email') || '').trim().toLowerCase();
  const password = String(formData.get('password') || '');

  if (!email || !password) {
    return { error: 'O e-mail e a palavra-passe são obrigatórios.' };
  }

  const dbUser = await prisma.user.findUnique({ where: { email } });
  if (!dbUser || !verifyPassword(password, dbUser.passwordHash)) {
    return { error: 'Credenciais incorretas.' };
  }

  await setSessionCookie({
    id: dbUser.id,
    email: dbUser.email,
    role: dbUser.role,
  });

  revalidatePath('/', 'layout');
  return { success: true };
}

export async function registerUser(formData: FormData): Promise<{ success?: boolean; error?: string; message?: string }> {
  const ip = await getClientIp();
  const rl = await checkRateLimit(`register_${ip}`, 5, 1800); // 5 registrations per 30 mins
  if (!rl.success) {
    return { error: 'Demasiadas tentativas de registo. Por favor, tente novamente mais tarde.' };
  }

  const username = String(formData.get('username') || '').trim();
  const email = String(formData.get('email') || '').trim().toLowerCase();
  const password = String(formData.get('password') || '');

  if (!email || !password || !username) {
    return { error: 'Todos os campos são obrigatórios.' };
  }

  if (password.length < 8) {
    return { error: 'A palavra-passe deve conter pelo menos 8 carateres.' };
  }

  const existingUser = await prisma.user.findUnique({ where: { email } });

  // Prevent overwriting an existing account that already has a password or is ADMIN
  if (existingUser && (existingUser.passwordHash || existingUser.role === 'ADMIN')) {
    return { error: 'Já existe uma conta associada a este endereço de e-mail ou os dados são inválidos.' };
  }

  const passwordHash = hashPassword(password);
  const dbUser = existingUser
    ? await prisma.user.update({
      where: { id: existingUser.id },
      data: { passwordHash },
    })
    : await prisma.user.create({
      data: {
        email,
        passwordHash,
        role: 'CUSTOMER',
      },
    });

  await setSessionCookie({
    id: dbUser.id,
    email: dbUser.email,
    role: dbUser.role,
  });

  revalidatePath('/', 'layout');
  return { success: true };
}

export async function logoutUser() {
  await clearSessionCookie();
  revalidatePath('/', 'layout');
  return { success: true };
}

export async function checkHasAdmin(): Promise<boolean> {
  try {
    const adminCount = await prisma.user.count({
      where: { role: 'ADMIN', passwordHash: { not: null } },
    });
    return adminCount > 0;
  } catch (e) {
    console.error('Error checking admin count:', e);
    return true;
  }
}

export async function setupAdmin(formData: FormData) {
  const ip = await getClientIp();
  const rl = await checkRateLimit(`setup_admin_${ip}`, 10, 3600); // 10 attempts per hour
  if (!rl.success) {
    return { error: 'Zu viele Versuche. Bitte warten Sie eine Weile.' };
  }

  const email = String(formData.get('email') || '').trim().toLowerCase();
  const password = String(formData.get('password') || '');

  if (!email || !password) {
    return { error: 'E-Mail und Passwort sind erforderlich.' };
  }

  if (password.length < 8) {
    return { error: 'Das Passwort muss mindestens 8 Zeichen lang sein.' };
  }

  // Only allow setup if no admin with a password exists yet
  const activeAdminCount = await prisma.user.count({
    where: { role: 'ADMIN', passwordHash: { not: null } },
  });
  if (activeAdminCount > 0) {
    return { error: 'Ein Administrator wurde bereits eingerichtet.' };
  }

  const passwordHash = hashPassword(password);
  const adminUser = await prisma.user.upsert({
    where: { email },
    update: { role: 'ADMIN', passwordHash },
    create: {
      email,
      passwordHash,
      role: 'ADMIN',
    },
  });

  await setSessionCookie({
    id: adminUser.id,
    email: adminUser.email,
    role: 'ADMIN',
  });

  revalidatePath('/admin', 'layout');
  revalidatePath('/', 'layout');
  return { success: true };
}

export async function loginAdmin(formData: FormData) {
  const ip = await getClientIp();
  const rl = await checkRateLimit(`login_admin_${ip}`, 15, 900); // 15 attempts per 15 mins
  if (!rl.success) {
    return { error: 'Zu viele Anmeldeversuche. Bitte warten Sie 15 Minuten.' };
  }

  const email = String(formData.get('email') || '').trim().toLowerCase();
  const password = String(formData.get('password') || '');

  if (!email || !password) {
    return { error: 'E-Mail und Passwort sind erforderlich.' };
  }

  // If no admin with a password exists yet (e.g. fresh DB or right after Neon migration),
  // automatically initialize the admin password on first setup!
  const activeAdminCount = await prisma.user.count({
    where: { role: 'ADMIN', passwordHash: { not: null } },
  });
  if (activeAdminCount === 0) {
    return await setupAdmin(formData);
  }

  const user = await prisma.user.findUnique({ where: { email } });
  if (!user || !verifyPassword(password, user.passwordHash)) {
    return { error: 'Ungültige Anmeldedaten. Bitte überprüfen Sie Ihre E-Mail und Ihr Passwort.' };
  }

  if (user.role !== 'ADMIN') {
    await clearSessionCookie();
    return { error: 'Zugriff verweigert. Sie besitzen keine Administratorrechte.' };
  }

  await setSessionCookie({
    id: user.id,
    email: user.email,
    role: 'ADMIN',
  });

  revalidatePath('/admin', 'layout');
  return { success: true };
}

export async function getUserRole() {
  try {
    const session = await getSessionFromCookies();
    if (!session) return null;
    // Session cookie is HMAC-SHA256 signed — returning its role avoids a Postgres lookup on every page load
    // (privileged admin pages and mutations still verify the user in DB via requireAdmin()).
    return session.role;
  } catch (e) {
    console.error('Error fetching user role', e);
  }
  return null;
}
