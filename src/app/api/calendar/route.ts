import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { apiErrorResponse } from '@/lib/api-error';
import { getCalendarEpisodes } from '@/lib/services/calendar';

const MIN_YEAR = 1900;
const MAX_YEAR = 2100;

export async function GET(req: NextRequest) {
  const session = await auth();
  if (!session) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });

  const y = Number.parseInt(req.nextUrl.searchParams.get('year') ?? '', 10);
  const m = Number.parseInt(req.nextUrl.searchParams.get('month') ?? '', 10);
  const scope = req.nextUrl.searchParams.get('scope') === 'all' ? 'all' : 'me';

  if (
    !Number.isInteger(y) || y < MIN_YEAR || y > MAX_YEAR ||
    !Number.isInteger(m) || m < 1 || m > 12
  ) {
    return NextResponse.json({ episodes: [] });
  }

  try {
    return NextResponse.json(await getCalendarEpisodes(session.user.id, y, m, scope));
  } catch (err) {
    return apiErrorResponse('GET /api/calendar', err);
  }
}
