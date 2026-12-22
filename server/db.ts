import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = path.join(dataDir, 'adey.db');
export const db = new Database(dbPath);

db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      phone TEXT NOT NULL UNIQUE,
      full_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'customer',
      referral_code TEXT NOT NULL UNIQUE,
      referred_by_user_id INTEGER REFERENCES users(id),
      has_purchased_package INTEGER NOT NULL DEFAULT 0,
      first_purchased_at TEXT,
      referral_bonus_paid_for_user INTEGER NOT NULL DEFAULT 0,
      wallet_balance_etb INTEGER NOT NULL DEFAULT 0,
      phone_verified INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS otp_requests (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      phone TEXT NOT NULL,
      purpose TEXT NOT NULL,
      code_hash TEXT NOT NULL,
      expires_at TEXT NOT NULL,
      attempts INTEGER NOT NULL DEFAULT 0,
      verified_at TEXT,
      verification_token TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS packages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name_en TEXT NOT NULL,
      name_am TEXT NOT NULL,
      subtitle_en TEXT NOT NULL,
      subtitle_am TEXT NOT NULL,
      price_etb INTEGER NOT NULL,
      items_en TEXT NOT NULL,
      items_am TEXT NOT NULL,
      image_url TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      order_code TEXT NOT NULL UNIQUE,
      user_id INTEGER NOT NULL REFERENCES users(id),
      package_id INTEGER NOT NULL REFERENCES packages(id),
      package_name_snapshot TEXT NOT NULL,
      amount_etb INTEGER NOT NULL,
      payment_method TEXT NOT NULL,
      transaction_link TEXT NOT NULL,
      transaction_ref TEXT NOT NULL UNIQUE,
      status TEXT NOT NULL,
      verification_provider TEXT NOT NULL,
      verification_details TEXT NOT NULL,
      reviewed_by_admin_id INTEGER REFERENCES users(id),
      admin_note TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      verified_at TEXT
    );

    CREATE TABLE IF NOT EXISTS referral_rewards (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      inviter_user_id INTEGER NOT NULL REFERENCES users(id),
      referred_user_id INTEGER NOT NULL UNIQUE REFERENCES users(id),
      order_id INTEGER NOT NULL REFERENCES orders(id),
      amount_etb INTEGER NOT NULL DEFAULT 40,
      status TEXT NOT NULL DEFAULT 'pending',
      eligible_at TEXT NOT NULL,
      credited_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS wallet_ledger (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id),
      change_etb INTEGER NOT NULL,
      balance_after_etb INTEGER NOT NULL,
      entry_type TEXT NOT NULL,
      reference_type TEXT,
      reference_id INTEGER,
      description TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS withdrawals (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id),
      amount_etb INTEGER NOT NULL,
      payout_method TEXT NOT NULL,
      account_name TEXT NOT NULL,
      account_number TEXT NOT NULL,
      bank_name TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      admin_note TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      processed_at TEXT
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id);
    CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status);
    CREATE INDEX IF NOT EXISTS idx_ledger_user ON wallet_ledger(user_id);
    CREATE INDEX IF NOT EXISTS idx_withdrawals_user ON withdrawals(user_id);
    CREATE INDEX IF NOT EXISTS idx_otp_phone ON otp_requests(phone, purpose);
    CREATE INDEX IF NOT EXISTS idx_referral_rewards_pending ON referral_rewards(status, eligible_at);
  `);

  // Ensure users.first_purchased_at exists on migrated DBs
  const userColumns = db.prepare(`PRAGMA table_info(users)`).all() as Array<{ name: string }>;
  if (!userColumns.some((col) => col.name === 'first_purchased_at')) {
    db.exec(`ALTER TABLE users ADD COLUMN first_purchased_at TEXT`);
  }

  const pkgCount = db.prepare('SELECT COUNT(*) AS count FROM packages').get() as { count: number };
  if (pkgCount.count === 0) {
    const insertPkg = db.prepare(`
      INSERT INTO packages (
        slug, name_en, name_am, subtitle_en, subtitle_am,
        price_etb, items_en, items_am, image_url, is_active, sort_order
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `);

    const seed = db.transaction(() => {
      insertPkg.run(
        'starter',
        'Starter',
        'መነሻ ጥቅል',
        'Daily botanical cleansing & hydration ritual',
        'የዕለት ተዕለት የእፅዋት ማጽጃ እና እርጥበት እንክብካቤ',
        100,
        JSON.stringify([
          'Botanical Facial Cleanser (100ml)',
          'Rose & Chamomile Gentle Mist (50ml)',
          'Daily Shea & Lavender Moisturizer (50g)',
        ]),
        JSON.stringify([
          'የእፅዋት ፊት ማጽጃ (100 ሚ.ሊ)',
          'የጽጌረዳ እና ካሞሜላ ቶነር (50 ሚ.ሊ)',
          'የዕለት ሺያ እና ላቬንደር ክሬም (50 ግ)',
        ]),
        '/src/assets/images/pkg_starter_kit_1797935266079.jpg',
        1
      );

      insertPkg.run(
        'glow',
        'Glow',
        'አንጸባራቂ ጥቅል',
        'Brightening vitamin C & botanical clay radiance set',
        'ፊትን የሚያበራ ቫይታሚን ሲ እና የአደይ አበባ ጥቅል',
        580,
        JSON.stringify([
          'Brightening Vitamin C Serum (30ml)',
          'Hydra-Glow Hyaluronic Essence (100ml)',
          'Adey Blossom Clay Mask (50ml)',
          'Rose Dawn Tinted Lip Balm',
          'Woven Ethiopian Linen Travel Pouch',
        ]),
        JSON.stringify([
          'ቫይታሚን ሲ አንጸባራቂ ሴረም (30 ሚ.ሊ)',
          'ሃይድራ-ግሎው ኢሰንስ (100 ሚ.ሊ)',
          'የአደይ አበባ የሸክላ ማስክ (50 ሚ.ሊ)',
          'የከንፈር ቅባት (Rose Dawn)',
          'በእጅ የተሸመነ የሊነን ቦርሳ',
        ]),
        '/src/assets/images/pkg_glow_collection_1797935265964.jpg',
        2
      );

      insertPkg.run(
        'premium',
        'Premium',
        'ፕሪሚየም ጥቅል',
        'Complete 7-piece Ethiopian highland beauty reserve',
        'ሙሉ ባለ 7 ክፍል የአደይ ንግሥት የውበት ስጦታ ሳጥን',
        750,
        JSON.stringify([
          'Moringa & Honey Nourishing Body Oil (150ml)',
          'Botanical Eye Elixir (30ml)',
          'Deep Cleansing Balm (100ml)',
          'Hydrating Peptide Serum (50ml)',
          'Night Repair Reserve Cream (50g)',
          'Hand-Carved Olive Wood Gua Sha',
          'Signature Keepsake Gift Box',
        ]),
        JSON.stringify([
          'የሞሪንጋ እና ማር የሰውነት ዘይት (150 ሚ.ሊ)',
          'የዓይን ዙሪያ ኤሊክሲር (30 ሚ.ሊ)',
          'ጥልቅ ማጽጃ ባልም (100 ሚ.ሊ)',
          'ሃይድሬቲንግ ሴረም (50 ሚ.ሊ)',
          'የሌሊት ማደሻ ክሬም (50 ግ)',
          'በእጅ የተቀረጸ የወይራ እንጨት ጓሻ',
          'የአደይ ፕሪሚየም የስጦታ ሳጥን',
        ]),
        '/src/assets/images/pkg_premium_ritual_1797935265285.jpg',
        3
      );
    });
    seed();
  } else {
    // Update existing default Starter package from 300 -> 100 ETB if untouched
    db.prepare(`UPDATE packages SET price_etb = 100, updated_at = datetime('now') WHERE slug = 'starter' AND price_etb = 300`).run();
  }

  const accountNameDefault = process.env.COMPANY_ACCOUNT_NAME?.trim() || 'Warku Duki';
  const telebirrDefault = process.env.COMPANY_TELEBIRR_ACCOUNT?.trim() || '0935327403';
  const cbeDefault = process.env.COMPANY_CBE_ACCOUNT?.trim() || '1000456789012';
  const existingAccounts = db
    .prepare('SELECT value FROM app_settings WHERE key = ?')
    .get('company_receiver_accounts') as { value: string } | undefined;

  if (!existingAccounts) {
    db.prepare('INSERT INTO app_settings (key, value) VALUES (?, ?)').run(
      'company_receiver_accounts',
      JSON.stringify({
        accountName: accountNameDefault,
        telebirr: telebirrDefault,
        cbe: cbeDefault,
      })
    );
  } else {
    // Update placeholder default if still set to old 0911002233
    try {
      const parsed = JSON.parse(existingAccounts.value) as Partial<CompanyAccounts>;
      if (parsed.telebirr === '0911002233') {
        db.prepare('UPDATE app_settings SET value = ? WHERE key = ?').run(
          JSON.stringify({
            accountName: accountNameDefault,
            telebirr: telebirrDefault,
            cbe: parsed.cbe || cbeDefault,
          }),
          'company_receiver_accounts'
        );
      }
    } catch {
      // ignore parse fallback
    }
  }
}

export interface CompanyAccounts {
  accountName: string;
  telebirr: string;
  cbe: string;
}

export function getCompanyAccounts(): CompanyAccounts {
  const row = db
    .prepare('SELECT value FROM app_settings WHERE key = ?')
    .get('company_receiver_accounts') as { value: string } | undefined;
  if (row) {
    try {
      const parsed = JSON.parse(row.value) as Partial<CompanyAccounts>;
      return {
        accountName: parsed.accountName || process.env.COMPANY_ACCOUNT_NAME || 'Warku Duki',
        telebirr: parsed.telebirr || process.env.COMPANY_TELEBIRR_ACCOUNT || '0935327403',
        cbe: parsed.cbe || process.env.COMPANY_CBE_ACCOUNT || '1000456789012',
      };
    } catch {
      // fallback below
    }
  }
  return {
    accountName: process.env.COMPANY_ACCOUNT_NAME || 'Warku Duki',
    telebirr: process.env.COMPANY_TELEBIRR_ACCOUNT || '0935327403',
    cbe: process.env.COMPANY_CBE_ACCOUNT || '1000456789012',
  };
}
