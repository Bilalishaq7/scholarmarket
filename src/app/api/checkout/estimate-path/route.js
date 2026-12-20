import { NextResponse } from 'next/server';
import { getUserFromCookie } from '@/lib/api/auth';
import { estimateStrictReceive } from '@/lib/stellar/pathPayment';

export async function POST(request) {
  if (!await getUserFromCookie(request)) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  try {
    const body = await request.json();
    if (!body.destinationAsset || !body.destinationAmount) return NextResponse.json({ error: 'destinationAsset and destinationAmount are required' }, { status: 400 });
    const quote = await estimateStrictReceive(body);
    return NextResponse.json({ sourceAmount: quote.sourceAmount, destinationAmount: quote.destinationAmount, path: quote.path, slippageTolerance: 0.01 });
  } catch (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }
}
