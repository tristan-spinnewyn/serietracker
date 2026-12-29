'use server';

import { revalidatePath } from 'next/cache';
import { auth } from '@/lib/auth';
import { markAllNotificationsReadForUser } from '@/lib/services/notifications';

export async function markAllNotificationsRead() {
  const session = await auth();
  if (!session?.user?.id) return;
  await markAllNotificationsReadForUser(session.user.id);
  revalidatePath('/notifications');
}
