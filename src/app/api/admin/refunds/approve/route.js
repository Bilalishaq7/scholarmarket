import { NextResponse } from 'next/server';
import { getDb } from '@/lib/mongodb';
import { verifyAdminAuth } from '@/lib/auth/adminAuth';
import { approveRefundOnChain } from '@/lib/stellar/refundService';
import { auditLog } from '@/lib/api/audit';
import { parseObjectId } from '@/lib/api/validation';

import { logger } from "@/lib/logger";
export async function POST(request) {
  try {
    const auth = await verifyAdminAuth(request);
    if (!auth.authorized) {
      return NextResponse.json({ error: auth.error }, { status: auth.status });
    }
    const user = auth.user;

    let body;
    try {
      body = await request.json();
    } catch {
      return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
    }
    const { refundId } = body || {};

    if (!refundId) {
      return NextResponse.json({ error: 'Missing refundId' }, { status: 400 });
    }

    const refundObjectId = parseObjectId(refundId);
    if (!refundObjectId) {
      return NextResponse.json({ error: 'Invalid refundId' }, { status: 400 });
    }

    const db = await getDb();
    const refundCollection = db.collection('refunds');
    
    const refundRecord = await refundCollection.findOne({ _id: refundObjectId });

    if (!refundRecord) {
      return NextResponse.json({ error: 'Refund record not found' }, { status: 404 });
    }

    if (refundRecord.status === 'approved') {
      return NextResponse.json({ error: 'Refund is already approved' }, { status: 400 });
    }

    // Interact with the smart contract
    const onChainResult = await approveRefundOnChain(
      refundId,
      refundRecord.buyerAddress,
      refundRecord.amount,
      refundRecord.asset || 'USDC'
    );

    if (onChainResult.success) {
      // Update DB record
      await refundCollection.updateOne(
        { _id: refundObjectId },
        { 
          $set: { 
            status: 'approved',
            transactionHash: onChainResult.hash,
            approvedAt: new Date(),
            approvedBy: user.walletAddress || user._id
          }
        }
      );

      auditLog({
        event: "admin_refund_approved",
        route: "admin/refunds/approve",
        method: "POST",
        status: 200,
        adminAddress: user.walletAddress,
        refundId
      });

      return NextResponse.json({ success: true, transactionHash: onChainResult.hash });
    } else {
      return NextResponse.json({ error: 'On-chain refund approval failed' }, { status: 500 });
    }

  } catch (error) {
    logger.error('POST /api/admin/refunds/approve error:', error);
    return NextResponse.json({ error: 'Server error' }, { status: 500 });
  }
}
