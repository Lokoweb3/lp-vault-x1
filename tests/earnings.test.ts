/**
 * Unit test for the "earned on deposit" figures shown on a vault card. No chain needed:
 *
 *   npm run test:unit
 */
import assert from "node:assert/strict";
import { PublicKey } from "@solana/web3.js";
import { earnings, isqrt, pendingFeeLp, type Lock, type RewardQuote } from "../client/lp-lock-nft.js";
import type { Pool } from "../client/xdex.js";

const key = PublicKey.default;
const DAY = 86_400;

/** A quote for a vault of `lockedLp` opened when the pool held r0 x r0, with the pool now at r1 x r1. */
function quote(o: { lockedLp: bigint; supply: bigint; r0: bigint; r1: bigint; claimedLp?: bigint; lockedAt?: number }): RewardQuote {
  const principal = (o.lockedLp * isqrt(o.r0 * o.r0) + o.supply - 1n) / o.supply; // rounded up, as the program does
  const claimedLp = o.claimedLp ?? 0n;
  const lock: Lock = {
    address: key, nftMint: key, pool: key, lpMint: key, locker: key,
    lockedLp: o.lockedLp, principal, feeLpClaimed: claimedLp, lockedAt: o.lockedAt ?? 0, unlockAt: 365 * DAY,
  };
  const pool = { lpSupply: o.supply, lpDecimals: 9, mintDecimals: [9, 6] } as Pool;
  const lpInVault = o.lockedLp - claimedLp;
  const feeLp = pendingFeeLp(lpInVault, principal, isqrt(o.r1 * o.r1), o.supply);
  const share = (lp: bigint) => [(lp * o.r1) / o.supply, (lp * o.r1) / o.supply] as [bigint, bigint];
  return { lock, state: { pool, reserves: [o.r1, o.r1], tradeFeeRate: 0n }, lpInVault, feeLp, out: share(feeLp), min: share(feeLp), lockedValue: share(lpInVault) };
}

const near = (a: number, b: number, tol: number, what: string) => assert.ok(Math.abs(a - b) <= tol, `${what}: ${a} is not within ${tol} of ${b}`);

// Nothing earned yet: every figure is zero and the bar is empty.
{
  const e = earnings(quote({ lockedLp: 1_000_000n, supply: 10_000_000n, r0: 50_000_000n, r1: 50_000_000n }), 10 * DAY);
  assert.equal(e.percent, 0);
  assert.equal(e.claimedShare, 0);
  assert.deepEqual(e.earned, [0n, 0n]);
  assert.equal(e.yearlyPercent, 0);
}

// The pool grew 5% with supply unchanged: 5% earned, all of it waiting, and 36.5 days in that is 50% a year.
{
  const q = quote({ lockedLp: 1_000_000n, supply: 10_000_000n, r0: 50_000_000n, r1: 52_500_000n });
  const e = earnings(q, 36.5 * DAY);
  near(e.percent, 5, 0.001, "percent");
  assert.equal(e.claimedShare, 0);
  near(e.yearlyPercent!, 50, 0.01, "yearly");
  // Deposit plus earned is what the vault holds; the deposit is worth what went in, at the old reserves.
  near(Number(e.deposit[0]), 5_000_000, 10, "deposit tokens");
  near(Number(e.earned[0] + e.deposit[0]), Number(q.lockedValue[0]), 10, "deposit + earned");
}

// Half of the same fees claimed earlier: the total is unchanged, the bar splits roughly in half.
{
  const full = quote({ lockedLp: 1_000_000n, supply: 10_000_000n, r0: 50_000_000n, r1: 52_500_000n });
  const half = full.feeLp / 2n;
  const e = earnings(quote({ lockedLp: 1_000_000n, supply: 10_000_000n, r0: 50_000_000n, r1: 52_500_000n, claimedLp: half }), 36.5 * DAY);
  near(e.percent, 5, 0.001, "percent after a claim");
  near(e.claimedShare, 50, 0.01, "claimed share");
  near(Number(e.claimedLp + e.readyLp), Number(full.feeLp), 1, "claimed + ready"); // rounding can cost one LP unit
}

// Everything claimed: the bar is fully "claimed" and nothing is ready.
{
  const full = quote({ lockedLp: 1_000_000n, supply: 10_000_000n, r0: 50_000_000n, r1: 52_500_000n });
  const e = earnings(quote({ lockedLp: 1_000_000n, supply: 10_000_000n, r0: 50_000_000n, r1: 52_500_000n, claimedLp: full.feeLp }), 36.5 * DAY);
  assert.equal(e.readyLp, 0n);
  assert.equal(e.claimedShare, 100);
}

// Younger than a day: no yearly rate. An empty pool does not divide by zero.
{
  assert.equal(earnings(quote({ lockedLp: 1_000_000n, supply: 10_000_000n, r0: 50_000_000n, r1: 52_500_000n }), DAY - 1).yearlyPercent, null);
  const q = quote({ lockedLp: 1_000_000n, supply: 10_000_000n, r0: 50_000_000n, r1: 50_000_000n });
  q.state.reserves = [0n, 0n];
  const e = earnings(q, 10 * DAY);
  assert.equal(e.percent, 0);
  assert.deepEqual(e.deposit, [0n, 0n]);
}

console.log("earnings: ok");
