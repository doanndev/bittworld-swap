-- Create tables schema for coins, networks, coin_networks, and use_wallet_networks
-- This script should be run BEFORE init_coins_and_networks.sql

-- ============================================
-- 1. CREATE ENUMS
-- ============================================

-- Create coin_status enum
DO $$ BEGIN
    CREATE TYPE coin_status AS ENUM ('active', 'inactive');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- Create network_status enum
DO $$ BEGIN
    CREATE TYPE network_status AS ENUM ('active', 'inactive');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- Create coin_network_status enum
DO $$ BEGIN
    CREATE TYPE coin_network_status AS ENUM ('active', 'inactive');
EXCEPTION
    WHEN duplicate_object THEN null;
END $$;

-- ============================================
-- 2. CREATE COINS TABLE
-- ============================================

CREATE TABLE IF NOT EXISTS coins (
    coin_id SERIAL PRIMARY KEY,
    coin_name VARCHAR NOT NULL UNIQUE,
    coin_symbol VARCHAR NOT NULL UNIQUE,
    coin_logo VARCHAR,
    coin_website VARCHAR,
    coin_buy BOOLEAN NOT NULL,
    coin_withdraw BOOLEAN NOT NULL,
    coin_status coin_status NOT NULL DEFAULT 'active'
);

-- ============================================
-- 3. CREATE NETWORKS TABLE
-- ============================================

CREATE TABLE IF NOT EXISTS networks (
    net_id SERIAL PRIMARY KEY,
    net_name VARCHAR NOT NULL UNIQUE,
    net_symbol VARCHAR NOT NULL UNIQUE,
    net_logo VARCHAR,
    net_scan VARCHAR NOT NULL UNIQUE,
    net_status network_status NOT NULL DEFAULT 'active'
);

-- ============================================
-- 4. CREATE COIN_NETWORKS TABLE
-- ============================================

CREATE TABLE IF NOT EXISTS coin_networks (
    cn_id SERIAL PRIMARY KEY,
    cn_network_id INTEGER NOT NULL,
    cn_coin_id INTEGER NOT NULL,
    cn_coin_mint VARCHAR NOT NULL UNIQUE,
    cn_status coin_network_status NOT NULL DEFAULT 'active',
    CONSTRAINT fk_coin_network_network FOREIGN KEY (cn_network_id) REFERENCES networks(net_id) ON DELETE CASCADE,
    CONSTRAINT fk_coin_network_coin FOREIGN KEY (cn_coin_id) REFERENCES coins(coin_id) ON DELETE CASCADE
);

-- Create indexes for better performance
CREATE INDEX IF NOT EXISTS idx_coin_networks_network_id ON coin_networks(cn_network_id);
CREATE INDEX IF NOT EXISTS idx_coin_networks_coin_id ON coin_networks(cn_coin_id);

-- ============================================
-- 5. CREATE USE_WALLET_NETWORKS TABLE
-- ============================================

-- Note: This table references users table, so make sure users table exists first
-- If users table doesn't exist, you may need to create it or remove the foreign key constraint

CREATE TABLE IF NOT EXISTS use_wallet_networks (
    uwn_id SERIAL PRIMARY KEY,
    uwn_user_id INTEGER NOT NULL,
    uwn_end_path SMALLINT NOT NULL,
    uwn_network_id INTEGER NOT NULL,
    uwn_public_key VARCHAR NOT NULL UNIQUE,
    CONSTRAINT fk_wallet_network_network FOREIGN KEY (uwn_network_id) REFERENCES networks(net_id) ON DELETE CASCADE
    -- Uncomment below if users table exists:
    -- CONSTRAINT fk_wallet_network_user FOREIGN KEY (uwn_user_id) REFERENCES users(uid) ON DELETE CASCADE
);

-- Create sequence for uwn_id if it doesn't exist
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_sequences WHERE sequencename = 'use_wallet_networks_uwn_id_seq') THEN
        CREATE SEQUENCE use_wallet_networks_uwn_id_seq;
        ALTER TABLE use_wallet_networks ALTER COLUMN uwn_id SET DEFAULT nextval('use_wallet_networks_uwn_id_seq');
    END IF;
END $$;

-- Create indexes for better performance
CREATE INDEX IF NOT EXISTS idx_wallet_networks_user_id ON use_wallet_networks(uwn_user_id);
CREATE INDEX IF NOT EXISTS idx_wallet_networks_network_id ON use_wallet_networks(uwn_network_id);

-- ============================================
-- VERIFICATION
-- ============================================

-- Verify tables created
SELECT 
    table_name,
    table_type
FROM information_schema.tables
WHERE table_schema = 'public'
    AND table_name IN ('coins', 'networks', 'coin_networks', 'use_wallet_networks')
ORDER BY table_name;

