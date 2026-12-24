import { and, eq, sql } from 'drizzle-orm';
import { generateReferralCode } from '../../server/security.ts';
import { db } from './index.ts';
import { users, walletLedger } from './schema.ts';

export class DomainError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export async function getOrCreateUser(params: {
  uid: string;
  email: string;
  fullName?: string;
  phone?: string | null;
  referralCodeInput?: string;
}) {
  const cleanName = (params.fullName || params.email.split('@')[0] || 'Adey Customer').trim().slice(0, 80);
  const referralCode = generateReferralCode(cleanName);

  try {
    return await db.transaction(async (tx) => {
      let referrerId: number | null = null;
      const cleanRef = (params.referralCodeInput || '').trim().toUpperCase();

      if (cleanRef) {
        const refRow = await tx
          .select({ id: users.id, uid: users.uid })
          .from(users)
          .where(sql`UPPER(${users.referralCode}) = ${cleanRef}`)
          .limit(1);

        if (!refRow[0]) {
          throw new DomainError('Referral code was not found. Leave blank or check the code.', 400);
        }
        if (refRow[0].uid === params.uid) {
          throw new DomainError('Self-referral is not permitted.', 400);
        }
        referrerId = refRow[0].id;
      }

      const [upserted] = await tx
        .insert(users)
        .values({
          uid: params.uid,
          email: params.email,
          fullName: cleanName,
          phone: params.phone ?? null,
          role: 'customer',
          referralCode,
          referredByUserId: referrerId,
          hasPurchasedPackage: 0,
          walletBalanceEtb: 30,
        })
        .onConflictDoUpdate({
          target: users.uid,
          set: {
            email: params.email,
          },
        })
        .returning();

      const existingBonus = await tx
        .select({ id: walletLedger.id })
        .from(walletLedger)
        .where(and(eq(walletLedger.userId, upserted.id), eq(walletLedger.entryType, 'signup_bonus')))
        .limit(1);

      if (!existingBonus[0]) {
        // Ensure walletBalanceEtb includes the initial 30 ETB welcome bonus on first creation
        if (upserted.walletBalanceEtb < 30) {
          await tx
            .update(users)
            .set({ walletBalanceEtb: 30 })
            .where(eq(users.id, upserted.id));
          upserted.walletBalanceEtb = 30;
        }
        await tx.insert(walletLedger).values({
          userId: upserted.id,
          changeEtb: 30,
          balanceAfterEtb: upserted.walletBalanceEtb,
          entryType: 'signup_bonus',
          referenceType: 'user',
          referenceId: upserted.id,
          description: 'Welcome sign-up bonus (30 ETB)',
        });
      } else if (referrerId && !upserted.referredByUserId && !upserted.hasPurchasedPackage) {
        const [updated] = await tx
          .update(users)
          .set({ referredByUserId: referrerId })
          .where(eq(users.id, upserted.id))
          .returning();
        return updated;
      }

      return upserted;
    });
  } catch (error) {
    if (error instanceof DomainError) throw error;
    console.error('Database user upsert failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function updateUserProfile(
  uid: string,
  updates: { fullName?: string; phone?: string | null }
) {
  try {
    const existing = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    if (!existing[0]) {
      throw new DomainError('Account not found.', 404);
    }

    const nextName =
      updates.fullName && updates.fullName.trim().length >= 2
        ? updates.fullName.trim().slice(0, 80)
        : existing[0].fullName;
    const nextPhone = updates.phone !== undefined ? updates.phone : existing[0].phone;

    const [updated] = await db
      .update(users)
      .set({
        fullName: nextName,
        phone: nextPhone,
      })
      .where(eq(users.uid, uid))
      .returning();

    return updated;
  } catch (error) {
    if (error instanceof DomainError) throw error;
    console.error('Database user profile update failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}

export async function getUserByUid(uid: string) {
  try {
    const rows = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    return rows[0] ?? null;
  } catch (error) {
    console.error('Database user lookup failed:', error);
    throw new Error('Database query failed. Please try again later.', { cause: error });
  }
}
