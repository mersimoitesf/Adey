import { and, asc, desc, eq, lte, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { db } from './index.ts';
import {
  appSettings,
  dailyRewards,
  orders,
  packages,
  referralRewards,
  users,
  walletLedger,
  withdrawals,
} from './schema.ts';
import { DomainError } from './users.ts';

export interface CompanyAccounts {
  accountName: string;
  telebirr: string;
  cbe: string;
}

function isPgUniqueViolation(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const rec = err as { code?: unknown; cause?: { code?: unknown } };
  return rec.code === '23505' || rec.cause?.code === '23505';
}

function wrapDbError(label: string, err: unknown): never {
  if (err instanceof DomainError) throw err;
  console.error(`${label}:`, err);
  throw new Error('Database query failed. Please try again later.', { cause: err });
}

let seededInMemory = false;

export async function ensureSeeded(): Promise<void> {
  if (seededInMemory) return;

  try {
    const existingPkgs = await db.select({ id: packages.id }).from(packages).limit(1);
    if (existingPkgs.length === 0) {
      await db
        .insert(packages)
        .values([
          {
            slug: 'starter',
            nameEn: 'Starter',
            nameAm: 'መነሻ ጥቅል',
            subtitleEn: 'Daily botanical cleansing & hydration ritual',
            subtitleAm: 'የዕለት ተዕለት የእፅዋት ማጽጃ እና እርጥበት እንክብካቤ',
            priceEtb: 100,
            dailyRewardEtb: 40,
            itemsEn: JSON.stringify([
              'Botanical Facial Cleanser (100ml)',
              'Rose & Chamomile Gentle Mist (50ml)',
              'Daily Shea & Lavender Moisturizer (50g)',
            ]),
            itemsAm: JSON.stringify([
              'የእፅዋት ፊት ማጽጃ (100 ሚ.ሊ)',
              'የጽጌረዳ እና ካሞሜላ ቶነር (50 ሚ.ሊ)',
              'የዕለት ሺያ እና ላቬንደር ክሬም (50 ግ)',
            ]),
            imageUrl: '/src/assets/images/pkg_starter_kit_1797935266079.jpg',
            isActive: 1,
            sortOrder: 1,
          },
          {
            slug: 'glow',
            nameEn: 'Glow',
            nameAm: 'አንጸባራቂ ጥቅል',
            subtitleEn: 'Brightening vitamin C & botanical clay radiance set',
            subtitleAm: 'ፊትን የሚያበራ ቫይታሚን ሲ እና የአደይ አበባ ጥቅል',
            priceEtb: 580,
            dailyRewardEtb: 100,
            itemsEn: JSON.stringify([
              'Brightening Vitamin C Serum (30ml)',
              'Hydra-Glow Hyaluronic Essence (100ml)',
              'Adey Blossom Clay Mask (50ml)',
              'Rose Dawn Tinted Lip Balm',
              'Woven Ethiopian Linen Travel Pouch',
            ]),
            itemsAm: JSON.stringify([
              'ቫይታሚን ሲ አንጸባራቂ ሴረም (30 ሚ.ሊ)',
              'ሃይድራ-ግሎው ኢሰንስ (100 ሚ.ሊ)',
              'የአደይ አበባ የሸክላ ማስክ (50 ሚ.ሊ)',
              'የከንፈር ቅባት (Rose Dawn)',
              'በእጅ የተሸመነ የሊነን ቦርሳ',
            ]),
            imageUrl: '/src/assets/images/pkg_glow_collection_1797935265964.jpg',
            isActive: 1,
            sortOrder: 2,
          },
          {
            slug: 'premium',
            nameEn: 'Premium',
            nameAm: 'ፕሪሚየም ጥቅል',
            subtitleEn: 'Complete 7-piece Ethiopian highland beauty reserve',
            subtitleAm: 'ሙሉ ባለ 7 ክፍል የአደይ ንግሥት የውበት ስጦታ ሳጥን',
            priceEtb: 750,
            dailyRewardEtb: 170,
            itemsEn: JSON.stringify([
              'Moringa & Honey Nourishing Body Oil (150ml)',
              'Botanical Eye Elixir (30ml)',
              'Deep Cleansing Balm (100ml)',
              'Hydrating Peptide Serum (50ml)',
              'Night Repair Reserve Cream (50g)',
              'Hand-Carved Olive Wood Gua Sha',
              'Signature Keepsake Gift Box',
            ]),
            itemsAm: JSON.stringify([
              'የሞሪንጋ እና ማር የሰውነት ዘይት (150 ሚ.ሊ)',
              'የዓይን ዙሪያ ኤሊክሲር (30 ሚ.ሊ)',
              'ጥልቅ ማጽጃ ባልም (100 ሚ.ሊ)',
              'ሃይድሬቲንግ ሴረም (50 ሚ.ሊ)',
              'የሌሊት ማደሻ ክሬም (50 ግ)',
              'በእጅ የተቀረጸ የወይራ እንጨት ጓሻ',
              'የአደይ ፕሪሚየም የስጦታ ሳጥን',
            ]),
            imageUrl: '/src/assets/images/pkg_premium_ritual_1797935265285.jpg',
            isActive: 1,
            sortOrder: 3,
          },
        ])
        .onConflictDoNothing({ target: packages.slug });
    }

    const accountNameDefault = process.env['COMPANY_ACCOUNT_NAME']?.trim() || 'Warku Duki';
    const telebirrDefault = process.env['COMPANY_TELEBIRR_ACCOUNT']?.trim() || '0935327403';
    const cbeDefault = process.env['COMPANY_CBE_ACCOUNT']?.trim() || '1000456789012';

    await db
      .insert(appSettings)
      .values({
        key: 'company_receiver_accounts',
        value: JSON.stringify({
          accountName: accountNameDefault,
          telebirr: telebirrDefault,
          cbe: cbeDefault,
        }),
      })
      .onConflictDoNothing({ target: appSettings.key });

    seededInMemory = true;
  } catch (err) {
    wrapDbError('ensureSeeded failed', err);
  }
}

export async function getCompanyAccounts(): Promise<CompanyAccounts> {
  try {
    await ensureSeeded();
    const rows = await db
      .select({ value: appSettings.value })
      .from(appSettings)
      .where(eq(appSettings.key, 'company_receiver_accounts'))
      .limit(1);

    if (rows[0]) {
      try {
        const parsed = JSON.parse(rows[0].value) as Partial<CompanyAccounts>;
        return {
          accountName: parsed.accountName || process.env['COMPANY_ACCOUNT_NAME'] || 'Warku Duki',
          telebirr: parsed.telebirr || process.env['COMPANY_TELEBIRR_ACCOUNT'] || '0935327403',
          cbe: parsed.cbe || process.env['COMPANY_CBE_ACCOUNT'] || '1000456789012',
        };
      } catch {
        // fallback below
      }
    }

    return {
      accountName: process.env['COMPANY_ACCOUNT_NAME'] || 'Warku Duki',
      telebirr: process.env['COMPANY_TELEBIRR_ACCOUNT'] || '0935327403',
      cbe: process.env['COMPANY_CBE_ACCOUNT'] || '1000456789012',
    };
  } catch (err) {
    wrapDbError('getCompanyAccounts failed', err);
  }
}

export async function saveCompanyAccounts(accounts: CompanyAccounts): Promise<CompanyAccounts> {
  try {
    await db
      .insert(appSettings)
      .values({
        key: 'company_receiver_accounts',
        value: JSON.stringify(accounts),
      })
      .onConflictDoUpdate({
        target: appSettings.key,
        set: { value: JSON.stringify(accounts) },
      });
    return getCompanyAccounts();
  } catch (err) {
    wrapDbError('saveCompanyAccounts failed', err);
  }
}

export async function getActivePackages() {
  try {
    await ensureSeeded();
    return await db
      .select()
      .from(packages)
      .where(eq(packages.isActive, 1))
      .orderBy(asc(packages.sortOrder), asc(packages.id));
  } catch (err) {
    wrapDbError('getActivePackages failed', err);
  }
}

export async function getAllPackages() {
  try {
    await ensureSeeded();
    return await db.select().from(packages).orderBy(asc(packages.sortOrder), asc(packages.id));
  } catch (err) {
    wrapDbError('getAllPackages failed', err);
  }
}

export async function getActivePackageById(packageId: number) {
  try {
    await ensureSeeded();
    const rows = await db
      .select()
      .from(packages)
      .where(and(eq(packages.id, packageId), eq(packages.isActive, 1)))
      .limit(1);
    return rows[0] ?? null;
  } catch (err) {
    wrapDbError('getActivePackageById failed', err);
  }
}

export async function updatePackageById(
  pkgId: number,
  data: {
    nameEn: string;
    nameAm: string;
    subtitleEn: string;
    subtitleAm: string;
    priceEtb: number;
    dailyRewardEtb: number;
    itemsEn: string[];
    itemsAm: string[];
    isActive: number;
  }
) {
  try {
    const updated = await db
      .update(packages)
      .set({
        nameEn: data.nameEn,
        nameAm: data.nameAm,
        subtitleEn: data.subtitleEn,
        subtitleAm: data.subtitleAm,
        priceEtb: data.priceEtb,
        dailyRewardEtb: data.dailyRewardEtb,
        itemsEn: JSON.stringify(data.itemsEn),
        itemsAm: JSON.stringify(data.itemsAm),
        isActive: data.isActive,
        updatedAt: new Date(),
      })
      .where(eq(packages.id, pkgId))
      .returning();

    return updated[0] ?? null;
  } catch (err) {
    wrapDbError('updatePackageById failed', err);
  }
}

export async function processMatureReferralRewards(): Promise<number> {
  try {
    const now = new Date();
    const buyerUsers = alias(users, 'buyer_users');
    const inviterUsers = alias(users, 'inviter_users');

    return await db.transaction(async (tx) => {
      const matured = await tx
        .select({
          id: referralRewards.id,
          inviterUserId: referralRewards.inviterUserId,
          referredUserId: referralRewards.referredUserId,
          orderId: referralRewards.orderId,
          amountEtb: referralRewards.amountEtb,
          referredName: buyerUsers.fullName,
        })
        .from(referralRewards)
        .innerJoin(buyerUsers, eq(buyerUsers.id, referralRewards.referredUserId))
        .innerJoin(inviterUsers, eq(inviterUsers.id, referralRewards.inviterUserId))
        .where(
          and(
            eq(referralRewards.status, 'pending'),
            eq(inviterUsers.hasPurchasedPackage, 1),
            eq(buyerUsers.hasPurchasedPackage, 1),
            lte(referralRewards.eligibleAt, now)
          )
        );

      let creditedCount = 0;
      for (const reward of matured) {
        const claimed = await tx
          .update(referralRewards)
          .set({ status: 'credited', creditedAt: now })
          .where(and(eq(referralRewards.id, reward.id), eq(referralRewards.status, 'pending')))
          .returning({ id: referralRewards.id });

        if (claimed.length !== 1) continue;

        const inviterRows = await tx
          .select({ walletBalanceEtb: users.walletBalanceEtb })
          .from(users)
          .where(eq(users.id, reward.inviterUserId))
          .limit(1);

        if (!inviterRows[0]) continue;

        const amountEtb = reward.amountEtb || 40;
        const newBalance = inviterRows[0].walletBalanceEtb + amountEtb;

        await tx
          .update(users)
          .set({ walletBalanceEtb: newBalance })
          .where(eq(users.id, reward.inviterUserId));

        await tx
          .update(users)
          .set({ referralBonusPaidForUser: 1 })
          .where(eq(users.id, reward.referredUserId));

        await tx.insert(walletLedger).values({
          userId: reward.inviterUserId,
          changeEtb: amountEtb,
          balanceAfterEtb: newBalance,
          entryType: 'referral_bonus',
          referenceType: 'order',
          referenceId: reward.orderId,
          description: `24h matured referral reward (+${amountEtb} ETB) for ${reward.referredName}`,
        });

        creditedCount += 1;
      }

      return creditedCount;
    });
  } catch (err) {
    wrapDbError('processMatureReferralRewards failed', err);
  }
}

export async function processDueDailyAwards(userId?: number): Promise<number> {
  const DAY_MS = 24 * 60 * 60 * 1000;

  try {
    const now = new Date();

    // Ensure any verified orders without a daily_rewards schedule get initialized idempotently
    const missingSchedules = await db
      .select({
        orderId: orders.id,
        userId: orders.userId,
        packageId: orders.packageId,
        verifiedAt: orders.verifiedAt,
        createdAt: orders.createdAt,
        dailyRewardEtb: packages.dailyRewardEtb,
      })
      .from(orders)
      .innerJoin(packages, eq(packages.id, orders.packageId))
      .leftJoin(dailyRewards, eq(dailyRewards.orderId, orders.id))
      .where(
        userId !== undefined
          ? and(eq(orders.status, 'verified'), eq(orders.userId, userId), sql`${dailyRewards.id} IS NULL`)
          : and(eq(orders.status, 'verified'), sql`${dailyRewards.id} IS NULL`)
      );

    for (const item of missingSchedules) {
      if (item.dailyRewardEtb <= 0) continue;
      const baseTime = item.verifiedAt ?? item.createdAt;
      await db
        .insert(dailyRewards)
        .values({
          userId: item.userId,
          orderId: item.orderId,
          packageId: item.packageId,
          dailyAmountEtb: item.dailyRewardEtb,
          lastCreditedAt: baseTime,
          nextCreditAt: new Date(baseTime.getTime() + DAY_MS),
          daysCredited: 0,
          totalCreditedEtb: 0,
          status: 'active',
        })
        .onConflictDoNothing({ target: dailyRewards.orderId });
    }

    return await db.transaction(async (tx) => {
      const dueRows = await tx
        .select({
          id: dailyRewards.id,
          userId: dailyRewards.userId,
          orderId: dailyRewards.orderId,
          dailyAmountEtb: dailyRewards.dailyAmountEtb,
          lastCreditedAt: dailyRewards.lastCreditedAt,
          daysCredited: dailyRewards.daysCredited,
          totalCreditedEtb: dailyRewards.totalCreditedEtb,
          packageName: packages.nameEn,
        })
        .from(dailyRewards)
        .innerJoin(packages, eq(packages.id, dailyRewards.packageId))
        .where(
          userId !== undefined
            ? and(
                eq(dailyRewards.userId, userId),
                eq(dailyRewards.status, 'active'),
                lte(dailyRewards.nextCreditAt, now)
              )
            : and(eq(dailyRewards.status, 'active'), lte(dailyRewards.nextCreditAt, now))
        );

      let totalAwardsCredited = 0;

      for (const row of dueRows) {
        const elapsedDays = Math.floor((now.getTime() - row.lastCreditedAt.getTime()) / DAY_MS);
        if (elapsedDays < 1 || row.dailyAmountEtb <= 0) continue;

        const creditEtb = elapsedDays * row.dailyAmountEtb;
        const newLastCreditedAt = new Date(row.lastCreditedAt.getTime() + elapsedDays * DAY_MS);
        const newNextCreditAt = new Date(newLastCreditedAt.getTime() + DAY_MS);

        const claimed = await tx
          .update(dailyRewards)
          .set({
            lastCreditedAt: newLastCreditedAt,
            nextCreditAt: newNextCreditAt,
            daysCredited: row.daysCredited + elapsedDays,
            totalCreditedEtb: row.totalCreditedEtb + creditEtb,
          })
          .where(
            and(
              eq(dailyRewards.id, row.id),
              eq(dailyRewards.daysCredited, row.daysCredited),
              eq(dailyRewards.status, 'active')
            )
          )
          .returning({ id: dailyRewards.id });

        if (claimed.length !== 1) continue;

        const userRows = await tx
          .select({ walletBalanceEtb: users.walletBalanceEtb })
          .from(users)
          .where(eq(users.id, row.userId))
          .limit(1);

        if (!userRows[0]) continue;

        const newBalance = userRows[0].walletBalanceEtb + creditEtb;
        await tx
          .update(users)
          .set({ walletBalanceEtb: newBalance })
          .where(eq(users.id, row.userId));

        await tx.insert(walletLedger).values({
          userId: row.userId,
          changeEtb: creditEtb,
          balanceAfterEtb: newBalance,
          entryType: 'daily_award',
          referenceType: 'order',
          referenceId: row.orderId,
          description:
            elapsedDays === 1
              ? `${row.packageName} daily award (+${row.dailyAmountEtb} ETB)`
              : `${row.packageName} daily award (${elapsedDays} days × ${row.dailyAmountEtb} ETB)`,
        });

        totalAwardsCredited += elapsedDays;
      }

      return totalAwardsCredited;
    });
  } catch (err) {
    wrapDbError('processDueDailyAwards failed', err);
  }
}

export async function settleVerifiedOrderTx(
  orderId: number,
  adminId: number | null,
  adminNote: string | null
): Promise<{ alreadyVerified: boolean; referralScheduled: boolean }> {
  try {
    const now = new Date();
    const plus24h = new Date(now.getTime() + 24 * 60 * 60 * 1000);

    return await db.transaction(async (tx) => {
      const orderRows = await tx.select().from(orders).where(eq(orders.id, orderId)).limit(1);
      const order = orderRows[0];
      if (!order) {
        throw new DomainError('Order not found.', 404);
      }
      if (order.status === 'verified') {
        return { alreadyVerified: true, referralScheduled: false };
      }

      await tx
        .update(orders)
        .set({
          status: 'verified',
          verifiedAt: now,
          reviewedByAdminId: adminId ?? order.reviewedByAdminId,
          adminNote: adminNote ?? order.adminNote,
        })
        .where(eq(orders.id, orderId));

      const buyerRows = await tx.select().from(users).where(eq(users.id, order.userId)).limit(1);
      const buyer = buyerRows[0];
      if (!buyer) {
        throw new DomainError('Buyer not found.', 404);
      }

      const wasFirstPurchase = buyer.hasPurchasedPackage === 0;
      await tx
        .update(users)
        .set({
          hasPurchasedPackage: 1,
          firstPurchasedAt: buyer.firstPurchasedAt ?? now,
        })
        .where(eq(users.id, buyer.id));

      const pkgRows = await tx
        .select({ dailyRewardEtb: packages.dailyRewardEtb })
        .from(packages)
        .where(eq(packages.id, order.packageId))
        .limit(1);
      const dailyAmountEtb = pkgRows[0]?.dailyRewardEtb ?? 0;

      if (dailyAmountEtb > 0) {
        await tx
          .insert(dailyRewards)
          .values({
            userId: buyer.id,
            orderId,
            packageId: order.packageId,
            dailyAmountEtb,
            lastCreditedAt: now,
            nextCreditAt: plus24h,
            daysCredited: 0,
            totalCreditedEtb: 0,
            status: 'active',
          })
          .onConflictDoNothing({ target: dailyRewards.orderId });
      }

      if (wasFirstPurchase) {
        await tx
          .update(referralRewards)
          .set({ eligibleAt: plus24h })
          .where(and(eq(referralRewards.inviterUserId, buyer.id), eq(referralRewards.status, 'pending')));
      }

      let referralScheduled = false;
      if (
        buyer.referredByUserId &&
        buyer.referralBonusPaidForUser === 0 &&
        buyer.referredByUserId !== buyer.id
      ) {
        const existingReward = await tx
          .select({ id: referralRewards.id })
          .from(referralRewards)
          .where(eq(referralRewards.referredUserId, buyer.id))
          .limit(1);

        if (!existingReward[0]) {
          await tx.insert(referralRewards).values({
            inviterUserId: buyer.referredByUserId,
            referredUserId: buyer.id,
            orderId,
            amountEtb: 40,
            status: 'pending',
            eligibleAt: plus24h,
          });
          referralScheduled = true;
        }
      }

      return { alreadyVerified: false, referralScheduled };
    });
  } catch (err) {
    wrapDbError('settleVerifiedOrderTx failed', err);
  }
}

export async function findOrderByTransactionRef(transactionRef: string) {
  try {
    const rows = await db
      .select({ id: orders.id, orderCode: orders.orderCode })
      .from(orders)
      .where(eq(orders.transactionRef, transactionRef))
      .limit(1);
    return rows[0] ?? null;
  } catch (err) {
    wrapDbError('findOrderByTransactionRef failed', err);
  }
}

export async function createOrderRecord(params: {
  orderCode: string;
  userId: number;
  packageId: number;
  packageNameSnapshot: string;
  amountEtb: number;
  paymentMethod: string;
  transactionLink: string;
  transactionRef: string;
  verificationProvider: string;
  verificationDetails: string;
}) {
  try {
    const [created] = await db
      .insert(orders)
      .values({
        orderCode: params.orderCode,
        userId: params.userId,
        packageId: params.packageId,
        packageNameSnapshot: params.packageNameSnapshot,
        amountEtb: params.amountEtb,
        paymentMethod: params.paymentMethod,
        transactionLink: params.transactionLink,
        transactionRef: params.transactionRef,
        status: 'pending_review',
        verificationProvider: params.verificationProvider,
        verificationDetails: params.verificationDetails,
      })
      .returning();

    return created;
  } catch (err) {
    if (isPgUniqueViolation(err)) {
      throw new DomainError('This transaction link has already been used.', 409);
    }
    wrapDbError('createOrderRecord failed', err);
  }
}

export async function getOrdersForFirebaseUid(uid: string) {
  try {
    return await db
      .select({
        id: orders.id,
        orderCode: orders.orderCode,
        packageId: orders.packageId,
        packageNameSnapshot: orders.packageNameSnapshot,
        amountEtb: orders.amountEtb,
        paymentMethod: orders.paymentMethod,
        transactionLink: orders.transactionLink,
        status: orders.status,
        verificationProvider: orders.verificationProvider,
        verificationDetails: orders.verificationDetails,
        adminNote: orders.adminNote,
        createdAt: orders.createdAt,
        verifiedAt: orders.verifiedAt,
      })
      .from(orders)
      .innerJoin(users, eq(orders.userId, users.id))
      .where(eq(users.uid, uid))
      .orderBy(desc(orders.id))
      .limit(50);
  } catch (err) {
    wrapDbError('getOrdersForFirebaseUid failed', err);
  }
}

export async function getOrderForUserByCode(uid: string, orderCode: string) {
  try {
    const rows = await db
      .select({
        id: orders.id,
        orderCode: orders.orderCode,
        packageId: orders.packageId,
        packageNameSnapshot: orders.packageNameSnapshot,
        amountEtb: orders.amountEtb,
        paymentMethod: orders.paymentMethod,
        transactionLink: orders.transactionLink,
        status: orders.status,
        verificationProvider: orders.verificationProvider,
        verificationDetails: orders.verificationDetails,
        adminNote: orders.adminNote,
        createdAt: orders.createdAt,
        verifiedAt: orders.verifiedAt,
      })
      .from(orders)
      .innerJoin(users, eq(orders.userId, users.id))
      .where(and(eq(orders.orderCode, orderCode), eq(users.uid, uid)))
      .limit(1);

    return rows[0] ?? null;
  } catch (err) {
    wrapDbError('getOrderForUserByCode failed', err);
  }
}

export async function getOrderById(orderId: number) {
  try {
    const rows = await db.select().from(orders).where(eq(orders.id, orderId)).limit(1);
    return rows[0] ?? null;
  } catch (err) {
    wrapDbError('getOrderById failed', err);
  }
}

export async function getOrderByCode(orderCode: string) {
  try {
    const rows = await db.select().from(orders).where(eq(orders.orderCode, orderCode)).limit(1);
    return rows[0] ?? null;
  } catch (err) {
    wrapDbError('getOrderByCode failed', err);
  }
}

export async function updateOrderVerification(
  orderId: number,
  verificationDetails: string,
  verificationProvider: string
) {
  try {
    await db
      .update(orders)
      .set({ verificationDetails, verificationProvider })
      .where(eq(orders.id, orderId));
  } catch (err) {
    wrapDbError('updateOrderVerification failed', err);
  }
}

export async function getWalletOverviewForUser(userId: number) {
  try {
    const ledger = await db
      .select()
      .from(walletLedger)
      .where(eq(walletLedger.userId, userId))
      .orderBy(desc(walletLedger.id))
      .limit(100);

    const userWithdrawals = await db
      .select()
      .from(withdrawals)
      .where(eq(withdrawals.userId, userId))
      .orderBy(desc(withdrawals.id))
      .limit(50);

    const invitedUsers = await db
      .select({
        id: users.id,
        fullName: users.fullName,
        hasPurchasedPackage: users.hasPurchasedPackage,
        referralBonusPaidForUser: users.referralBonusPaidForUser,
        createdAt: users.createdAt,
        rewardRowStatus: referralRewards.status,
        rewardAmountEtb: referralRewards.amountEtb,
        rewardEligibleAt: referralRewards.eligibleAt,
        rewardCreditedAt: referralRewards.creditedAt,
      })
      .from(users)
      .leftJoin(referralRewards, eq(referralRewards.referredUserId, users.id))
      .where(eq(users.referredByUserId, userId))
      .orderBy(desc(users.id))
      .limit(100);

    const activeDailyAwards = await db
      .select({
        id: dailyRewards.id,
        orderCode: orders.orderCode,
        packageNameEn: packages.nameEn,
        packageNameAm: packages.nameAm,
        dailyAmountEtb: dailyRewards.dailyAmountEtb,
        daysCredited: dailyRewards.daysCredited,
        totalCreditedEtb: dailyRewards.totalCreditedEtb,
        nextCreditAt: dailyRewards.nextCreditAt,
        lastCreditedAt: dailyRewards.lastCreditedAt,
        status: dailyRewards.status,
      })
      .from(dailyRewards)
      .innerJoin(orders, eq(orders.id, dailyRewards.orderId))
      .innerJoin(packages, eq(packages.id, dailyRewards.packageId))
      .where(eq(dailyRewards.userId, userId))
      .orderBy(desc(dailyRewards.id))
      .limit(50);

    return { ledger, withdrawals: userWithdrawals, invitedUsers, dailyAwards: activeDailyAwards };
  } catch (err) {
    wrapDbError('getWalletOverviewForUser failed', err);
  }
}

export async function createWithdrawalRequest(params: {
  uid: string;
  amountEtb: number;
  payoutMethod: 'telebirr' | 'bank';
  accountName: string;
  accountNumber: string;
  bankName: string;
}) {
  try {
    return await db.transaction(async (tx) => {
      const userRows = await tx.select().from(users).where(eq(users.uid, params.uid)).limit(1);
      const user = userRows[0];
      if (!user) {
        throw new DomainError('Account not found.', 404);
      }
      if (user.hasPurchasedPackage !== 1) {
        throw new DomainError(
          'Withdrawals are unlocked only after your first verified package purchase.',
          403
        );
      }
      if (user.walletBalanceEtb < params.amountEtb) {
        throw new DomainError('Insufficient wallet balance.', 400);
      }

      const newBalance = user.walletBalanceEtb - params.amountEtb;
      await tx.update(users).set({ walletBalanceEtb: newBalance }).where(eq(users.id, user.id));

      const [createdWithdrawal] = await tx
        .insert(withdrawals)
        .values({
          userId: user.id,
          amountEtb: params.amountEtb,
          payoutMethod: params.payoutMethod,
          accountName: params.accountName,
          accountNumber: params.accountNumber,
          bankName: params.payoutMethod === 'bank' ? params.bankName : 'Telebirr',
          status: 'pending',
        })
        .returning({ id: withdrawals.id });

      await tx.insert(walletLedger).values({
        userId: user.id,
        changeEtb: -params.amountEtb,
        balanceAfterEtb: newBalance,
        entryType: 'withdrawal_hold',
        referenceType: 'withdrawal',
        referenceId: createdWithdrawal.id,
        description: `Withdrawal request via ${params.payoutMethod === 'bank' ? params.bankName : 'Telebirr'} (${params.accountNumber})`,
      });

      return { withdrawalId: createdWithdrawal.id, newBalance };
    });
  } catch (err) {
    wrapDbError('createWithdrawalRequest failed', err);
  }
}

export async function getStoredAdminPasscodeHash(): Promise<string | null> {
  try {
    const rows = await db
      .select({ value: appSettings.value })
      .from(appSettings)
      .where(eq(appSettings.key, 'admin_passcode_hash'))
      .limit(1);
    return rows[0]?.value ?? null;
  } catch (err) {
    wrapDbError('getStoredAdminPasscodeHash failed', err);
  }
}

export async function claimInitialAdminPasscodeHash(hashed: string): Promise<void> {
  try {
    await db
      .insert(appSettings)
      .values({ key: 'admin_passcode_hash', value: hashed })
      .onConflictDoNothing({ target: appSettings.key });
  } catch (err) {
    wrapDbError('claimInitialAdminPasscodeHash failed', err);
  }
}

export async function updateAdminPasscodeHash(hashed: string): Promise<void> {
  try {
    await db
      .insert(appSettings)
      .values({ key: 'admin_passcode_hash', value: hashed })
      .onConflictDoUpdate({
        target: appSettings.key,
        set: { value: hashed },
      });
  } catch (err) {
    wrapDbError('updateAdminPasscodeHash failed', err);
  }
}

export async function getAdminOverviewData() {
  try {
    await ensureSeeded();

    const allPackages = await db
      .select()
      .from(packages)
      .orderBy(asc(packages.sortOrder), asc(packages.id));

    const orderRows = await db
      .select({
        id: orders.id,
        orderCode: orders.orderCode,
        packageNameSnapshot: orders.packageNameSnapshot,
        amountEtb: orders.amountEtb,
        paymentMethod: orders.paymentMethod,
        transactionLink: orders.transactionLink,
        status: orders.status,
        verificationProvider: orders.verificationProvider,
        verificationDetails: orders.verificationDetails,
        adminNote: orders.adminNote,
        createdAt: orders.createdAt,
        verifiedAt: orders.verifiedAt,
        buyerName: users.fullName,
        buyerPhone: users.phone,
        buyerEmail: users.email,
      })
      .from(orders)
      .innerJoin(users, eq(users.id, orders.userId))
      .orderBy(sql`CASE WHEN ${orders.status} = 'pending_review' THEN 0 ELSE 1 END`, desc(orders.id))
      .limit(100);

    const withdrawalRows = await db
      .select({
        id: withdrawals.id,
        amountEtb: withdrawals.amountEtb,
        payoutMethod: withdrawals.payoutMethod,
        accountName: withdrawals.accountName,
        accountNumber: withdrawals.accountNumber,
        bankName: withdrawals.bankName,
        status: withdrawals.status,
        adminNote: withdrawals.adminNote,
        createdAt: withdrawals.createdAt,
        processedAt: withdrawals.processedAt,
        userName: users.fullName,
        userPhone: users.phone,
        userEmail: users.email,
      })
      .from(withdrawals)
      .innerJoin(users, eq(users.id, withdrawals.userId))
      .orderBy(sql`CASE WHEN ${withdrawals.status} = 'pending' THEN 0 ELSE 1 END`, desc(withdrawals.id))
      .limit(100);

    const [totalUsersRow] = await db.select({ count: sql<number>`COUNT(*)` }).from(users);
    const [verifiedOrdersRow] = await db
      .select({
        count: sql<number>`COUNT(*)`,
        revenue: sql<number>`COALESCE(SUM(${orders.amountEtb}), 0)`,
      })
      .from(orders)
      .where(eq(orders.status, 'verified'));
    const [pendingReviewRow] = await db
      .select({ count: sql<number>`COUNT(*)` })
      .from(orders)
      .where(eq(orders.status, 'pending_review'));
    const [pendingWithdrawalsRow] = await db
      .select({ count: sql<number>`COUNT(*)` })
      .from(withdrawals)
      .where(eq(withdrawals.status, 'pending'));

    return {
      stats: {
        totalUsers: Number(totalUsersRow?.count ?? 0),
        verifiedOrders: Number(verifiedOrdersRow?.count ?? 0),
        pendingReviewOrders: Number(pendingReviewRow?.count ?? 0),
        totalRevenueEtb: Number(verifiedOrdersRow?.revenue ?? 0),
        pendingWithdrawals: Number(pendingWithdrawalsRow?.count ?? 0),
      },
      packages: allPackages,
      orders: orderRows,
      withdrawals: withdrawalRows,
    };
  } catch (err) {
    wrapDbError('getAdminOverviewData failed', err);
  }
}

export async function rejectOrderById(orderId: number, adminNote: string | null) {
  try {
    await db
      .update(orders)
      .set({
        status: 'rejected',
        adminNote: adminNote || 'Rejected by admin after manual verification',
      })
      .where(eq(orders.id, orderId));
  } catch (err) {
    wrapDbError('rejectOrderById failed', err);
  }
}

export async function decideWithdrawalById(
  withdrawalId: number,
  decision: 'approve' | 'reject',
  adminNote: string | null
) {
  try {
    const now = new Date();
    await db.transaction(async (tx) => {
      const wRows = await tx
        .select()
        .from(withdrawals)
        .where(eq(withdrawals.id, withdrawalId))
        .limit(1);
      const withdrawal = wRows[0];
      if (!withdrawal) throw new DomainError('Withdrawal request not found.', 404);
      if (withdrawal.status !== 'pending') {
        throw new DomainError('Withdrawal request was already processed.', 409);
      }

      if (decision === 'approve') {
        await tx
          .update(withdrawals)
          .set({
            status: 'approved',
            adminNote: adminNote || 'Payout sent',
            processedAt: now,
          })
          .where(eq(withdrawals.id, withdrawalId));
      } else {
        await tx
          .update(withdrawals)
          .set({
            status: 'rejected',
            adminNote: adminNote || 'Rejected and refunded to wallet',
            processedAt: now,
          })
          .where(eq(withdrawals.id, withdrawalId));

        const uRows = await tx.select().from(users).where(eq(users.id, withdrawal.userId)).limit(1);
        const user = uRows[0];
        if (!user) throw new DomainError('User not found.', 404);

        const newBalance = user.walletBalanceEtb + withdrawal.amountEtb;
        await tx
          .update(users)
          .set({ walletBalanceEtb: newBalance })
          .where(eq(users.id, withdrawal.userId));

        await tx.insert(walletLedger).values({
          userId: withdrawal.userId,
          changeEtb: withdrawal.amountEtb,
          balanceAfterEtb: newBalance,
          entryType: 'withdrawal_refund',
          referenceType: 'withdrawal',
          referenceId: withdrawalId,
          description: `Refund for rejected withdrawal #${withdrawalId}`,
        });
      }
    });
  } catch (err) {
    wrapDbError('decideWithdrawalById failed', err);
  }
}
