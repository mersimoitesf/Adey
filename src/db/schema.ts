import { relations } from 'drizzle-orm';
import { integer, pgTable, serial, text, timestamp } from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  phone: text('phone'),
  fullName: text('full_name').notNull(),
  role: text('role').notNull().default('customer'),
  referralCode: text('referral_code').notNull().unique(),
  referredByUserId: integer('referred_by_user_id'),
  hasPurchasedPackage: integer('has_purchased_package').notNull().default(0),
  firstPurchasedAt: timestamp('first_purchased_at'),
  referralBonusPaidForUser: integer('referral_bonus_paid_for_user').notNull().default(0),
  walletBalanceEtb: integer('wallet_balance_etb').notNull().default(0),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const packages = pgTable('packages', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  nameEn: text('name_en').notNull(),
  nameAm: text('name_am').notNull(),
  subtitleEn: text('subtitle_en').notNull(),
  subtitleAm: text('subtitle_am').notNull(),
  priceEtb: integer('price_etb').notNull(),
  dailyRewardEtb: integer('daily_reward_etb').notNull().default(40),
  itemsEn: text('items_en').notNull(),
  itemsAm: text('items_am').notNull(),
  imageUrl: text('image_url').notNull(),
  isActive: integer('is_active').notNull().default(1),
  sortOrder: integer('sort_order').notNull().default(0),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const orders = pgTable('orders', {
  id: serial('id').primaryKey(),
  orderCode: text('order_code').notNull().unique(),
  userId: integer('user_id')
    .references(() => users.id)
    .notNull(),
  packageId: integer('package_id')
    .references(() => packages.id)
    .notNull(),
  packageNameSnapshot: text('package_name_snapshot').notNull(),
  amountEtb: integer('amount_etb').notNull(),
  paymentMethod: text('payment_method').notNull(),
  transactionLink: text('transaction_link').notNull(),
  transactionRef: text('transaction_ref').notNull().unique(),
  status: text('status').notNull(),
  verificationProvider: text('verification_provider').notNull(),
  verificationDetails: text('verification_details').notNull(),
  reviewedByAdminId: integer('reviewed_by_admin_id').references(() => users.id),
  adminNote: text('admin_note'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  verifiedAt: timestamp('verified_at'),
});

export const referralRewards = pgTable('referral_rewards', {
  id: serial('id').primaryKey(),
  inviterUserId: integer('inviter_user_id')
    .references(() => users.id)
    .notNull(),
  referredUserId: integer('referred_user_id')
    .references(() => users.id)
    .notNull()
    .unique(),
  orderId: integer('order_id')
    .references(() => orders.id)
    .notNull(),
  amountEtb: integer('amount_etb').notNull().default(40),
  status: text('status').notNull().default('pending'),
  eligibleAt: timestamp('eligible_at').notNull(),
  creditedAt: timestamp('credited_at'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const walletLedger = pgTable('wallet_ledger', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id)
    .notNull(),
  changeEtb: integer('change_etb').notNull(),
  balanceAfterEtb: integer('balance_after_etb').notNull(),
  entryType: text('entry_type').notNull(),
  referenceType: text('reference_type'),
  referenceId: integer('reference_id'),
  description: text('description').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const withdrawals = pgTable('withdrawals', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id)
    .notNull(),
  amountEtb: integer('amount_etb').notNull(),
  payoutMethod: text('payout_method').notNull(),
  accountName: text('account_name').notNull(),
  accountNumber: text('account_number').notNull(),
  bankName: text('bank_name'),
  status: text('status').notNull().default('pending'),
  adminNote: text('admin_note'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  processedAt: timestamp('processed_at'),
});

export const dailyRewards = pgTable('daily_rewards', {
  id: serial('id').primaryKey(),
  userId: integer('user_id')
    .references(() => users.id)
    .notNull(),
  orderId: integer('order_id')
    .references(() => orders.id)
    .notNull()
    .unique(),
  packageId: integer('package_id')
    .references(() => packages.id)
    .notNull(),
  dailyAmountEtb: integer('daily_amount_etb').notNull(),
  lastCreditedAt: timestamp('last_credited_at').notNull(),
  nextCreditAt: timestamp('next_credit_at').notNull(),
  daysCredited: integer('days_credited').notNull().default(0),
  totalCreditedEtb: integer('total_credited_etb').notNull().default(0),
  status: text('status').notNull().default('active'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const appSettings = pgTable('app_settings', {
  key: text('key').primaryKey(),
  value: text('value').notNull(),
});

export const usersRelations = relations(users, ({ many }) => ({
  orders: many(orders),
  walletLedger: many(walletLedger),
  withdrawals: many(withdrawals),
}));

export const ordersRelations = relations(orders, ({ one }) => ({
  user: one(users, {
    fields: [orders.userId],
    references: [users.id],
  }),
  pkg: one(packages, {
    fields: [orders.packageId],
    references: [packages.id],
  }),
}));

export const walletLedgerRelations = relations(walletLedger, ({ one }) => ({
  user: one(users, {
    fields: [walletLedger.userId],
    references: [users.id],
  }),
}));

export const withdrawalsRelations = relations(withdrawals, ({ one }) => ({
  user: one(users, {
    fields: [withdrawals.userId],
    references: [users.id],
  }),
}));
