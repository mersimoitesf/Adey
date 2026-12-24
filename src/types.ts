export type Language = 'en' | 'am';

export type PageId = 'home' | 'packages' | 'auth' | 'checkout' | 'dashboard' | 'admin';

export interface PackageItem {
  id: number;
  slug: string;
  nameEn: string;
  nameAm: string;
  subtitleEn: string;
  subtitleAm: string;
  priceEtb: number;
  dailyRewardEtb: number;
  itemsEn: string[];
  itemsAm: string[];
  imageUrl: string;
  isActive: boolean;
  sortOrder: number;
}

export interface UserProfile {
  id: number;
  uid: string;
  email: string;
  phone: string | null;
  fullName: string;
  role: 'customer' | 'admin';
  referralCode: string;
  referredByUserId: number | null;
  hasPurchasedPackage: boolean;
  walletBalanceEtb: number;
  createdAt: string;
}

export interface CompanyAccounts {
  accountName: string;
  telebirr: string;
  cbe: string;
}

export type PaymentChannel =
  | 'telebirr'
  | 'cbe'
  | 'cbe_birr'
  | 'mpesa'
  | 'awash'
  | 'boa'
  | 'dashen'
  | 'tikur_pay';

export interface TikurPayDetails {
  outcome: 'verified' | 'pending_review';
  provider: 'tikur_pay' | 'mock';
  checks: {
    statusOk: boolean;
    amountOk: boolean;
    receiverOk: boolean;
    dateOk: boolean;
  };
  observedStatus?: string;
  observedAmountEtb?: number | null;
  observedReceiver?: string | null;
  observedPayerName?: string | null;
  observedBankName?: string | null;
  observedDateIso?: string | null;
  observedReference?: string | null;
  reason?: string;
}

export interface OrderRecord {
  id: number;
  orderCode: string;
  packageId?: number;
  packageName: string;
  amountEtb: number;
  paymentMethod: string;
  transactionLink: string;
  status: 'verified' | 'pending_review' | 'rejected';
  verificationProvider: string;
  verificationDetails: TikurPayDetails;
  adminNote?: string | null;
  createdAt: string;
  verifiedAt?: string | null;
  buyerName?: string;
  buyerPhone?: string;
}

export interface LedgerEntry {
  id: number;
  changeEtb: number;
  balanceAfterEtb: number;
  entryType: string;
  description: string;
  createdAt: string;
}

export interface WithdrawalRecord {
  id: number;
  amountEtb: number;
  payoutMethod: 'telebirr' | 'bank';
  accountName: string;
  accountNumber: string;
  bankName?: string | null;
  status: 'pending' | 'approved' | 'rejected';
  adminNote?: string | null;
  createdAt: string;
  processedAt?: string | null;
  userName?: string;
  userPhone?: string;
}

export interface InvitedUserRecord {
  id: number;
  fullName: string;
  hasPurchasedPackage: boolean;
  bonusCredited: boolean;
  rewardStatus:
    | 'awaiting_referred_purchase'
    | 'awaiting_inviter_purchase'
    | 'pending_24h'
    | 'credited';
  rewardAmountEtb: number;
  eligibleAt: string | null;
  creditedAt: string | null;
  createdAt: string;
}

export interface TikurPayDiagnostics {
  mode: 'live' | 'mock';
  hasApiKey: boolean;
  hasApiUrl: boolean;
  hasWebhookSecret?: boolean;
  apiUrlHost: string | null;
}

export interface DailyAwardRecord {
  id: number;
  orderCode: string;
  packageNameEn: string;
  packageNameAm: string;
  dailyAmountEtb: number;
  daysCredited: number;
  totalCreditedEtb: number;
  nextCreditAt: string | null;
  lastCreditedAt: string | null;
  status: string;
}

export interface WalletOverview {
  user: UserProfile;
  dailyAwards?: DailyAwardRecord[];
  ledger: LedgerEntry[];
  withdrawals: WithdrawalRecord[];
  invitedUsers: InvitedUserRecord[];
}

export interface AdminOverview {
  stats: {
    totalUsers: number;
    verifiedOrders: number;
    pendingReviewOrders: number;
    totalRevenueEtb: number;
    pendingWithdrawals: number;
  };
  accounts: CompanyAccounts;
  verifierMode: 'live' | 'mock';
  tikurPay?: TikurPayDiagnostics;
  packages: PackageItem[];
  orders: OrderRecord[];
  withdrawals: WithdrawalRecord[];
}
