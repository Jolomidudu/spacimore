export function calculateItemCommission(
  basisKobo: bigint,
  commissionBps: number,
) {
  if (basisKobo < 0n) throw new Error("Commission basis cannot be negative.");
  if (!Number.isInteger(commissionBps) || commissionBps < 0 || commissionBps > 10000) {
    throw new Error("Commission basis points must be between 0 and 10000.");
  }
  const commissionKobo = (basisKobo * BigInt(commissionBps)) / 10000n;
  return {
    commissionKobo,
    vendorPayableKobo: basisKobo - commissionKobo,
  };
}

export function isSettlementHoldComplete(deliveredAt: Date, now = new Date()) {
  const holdPeriodMs = 7 * 24 * 60 * 60 * 1000;
  return deliveredAt.getTime() + holdPeriodMs <= now.getTime();
}
