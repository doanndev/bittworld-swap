-- Script to initialize default coins and Solana network
-- This script creates: SOL, USDT, BITT, VOICE coins and Solana network with coin_networks

-- ============================================
-- 1. CREATE COINS
-- ============================================

-- Insert SOL coin
INSERT INTO coins (coin_name, coin_symbol, coin_logo, coin_website, coin_buy, coin_withdraw, coin_status)
VALUES ('Solana', 'SOL', NULL, NULL, false, false, 'active')
ON CONFLICT (coin_symbol) DO UPDATE SET
  coin_name = EXCLUDED.coin_name,
  coin_buy = EXCLUDED.coin_buy,
  coin_withdraw = EXCLUDED.coin_withdraw,
  coin_status = EXCLUDED.coin_status;

-- Insert USDT coin
INSERT INTO coins (coin_name, coin_symbol, coin_logo, coin_website, coin_buy, coin_withdraw, coin_status)
VALUES ('Tether USD', 'USDT', NULL, NULL, false, false, 'active')
ON CONFLICT (coin_symbol) DO UPDATE SET
  coin_name = EXCLUDED.coin_name,
  coin_buy = EXCLUDED.coin_buy,
  coin_withdraw = EXCLUDED.coin_withdraw,
  coin_status = EXCLUDED.coin_status;

-- Insert BITT coin
INSERT INTO coins (coin_name, coin_symbol, coin_logo, coin_website, coin_buy, coin_withdraw, coin_status)
VALUES ('Bittworld Token', 'BITT', NULL, NULL, true, false, 'active')
ON CONFLICT (coin_symbol) DO UPDATE SET
  coin_name = EXCLUDED.coin_name,
  coin_buy = EXCLUDED.coin_buy,
  coin_withdraw = EXCLUDED.coin_withdraw,
  coin_status = EXCLUDED.coin_status;

-- Insert VOICE coin
INSERT INTO coins (coin_name, coin_symbol, coin_logo, coin_website, coin_buy, coin_withdraw, coin_status)
VALUES ('Voice Token', 'VOICE', NULL, NULL, false, false, 'active')
ON CONFLICT (coin_symbol) DO UPDATE SET
  coin_name = EXCLUDED.coin_name,
  coin_buy = EXCLUDED.coin_buy,
  coin_withdraw = EXCLUDED.coin_withdraw,
  coin_status = EXCLUDED.coin_status;

-- ============================================
-- 2. CREATE SOLANA NETWORK
-- ============================================

-- Insert Solana network
INSERT INTO networks (net_name, net_symbol, net_logo, net_scan, net_status)
VALUES ('Solana', 'SOL', NULL, 'https://solscan.io', 'active')
ON CONFLICT (net_symbol) DO UPDATE SET
  net_name = EXCLUDED.net_name,
  net_scan = EXCLUDED.net_scan,
  net_status = EXCLUDED.net_status;

-- ============================================
-- 3. CREATE COIN_NETWORKS
-- ============================================

-- Get network_id and coin_ids for reference
DO $$
DECLARE
  sol_network_id INTEGER;
  sol_coin_id INTEGER;
  usdt_coin_id INTEGER;
  bitt_coin_id INTEGER;
  voice_coin_id INTEGER;
BEGIN
  -- Get network_id for Solana
  SELECT net_id INTO sol_network_id FROM networks WHERE net_symbol = 'SOL' LIMIT 1;
  
  -- Get coin_ids
  SELECT coin_id INTO sol_coin_id FROM coins WHERE coin_symbol = 'SOL' LIMIT 1;
  SELECT coin_id INTO usdt_coin_id FROM coins WHERE coin_symbol = 'USDT' LIMIT 1;
  SELECT coin_id INTO bitt_coin_id FROM coins WHERE coin_symbol = 'BITT' LIMIT 1;
  SELECT coin_id INTO voice_coin_id FROM coins WHERE coin_symbol = 'VOICE' LIMIT 1;

  -- Check if network and coins exist
  IF sol_network_id IS NULL THEN
    RAISE EXCEPTION 'Solana network not found. Please create network first.';
  END IF;

  IF sol_coin_id IS NULL OR usdt_coin_id IS NULL OR bitt_coin_id IS NULL OR voice_coin_id IS NULL THEN
    RAISE EXCEPTION 'One or more coins not found. Please create coins first.';
  END IF;

  -- Insert SOL coin_network (Native SOL - using wrapped SOL mint address)
  INSERT INTO coin_networks (cn_network_id, cn_coin_id, cn_coin_mint, cn_status)
  VALUES (sol_network_id, sol_coin_id, 'So11111111111111111111111111111111111111112', 'active')
  ON CONFLICT (cn_coin_mint) DO UPDATE SET
    cn_network_id = EXCLUDED.cn_network_id,
    cn_coin_id = EXCLUDED.cn_coin_id,
    cn_status = EXCLUDED.cn_status;

  -- Insert USDT coin_network (USDT mint address on Solana)
  INSERT INTO coin_networks (cn_network_id, cn_coin_id, cn_coin_mint, cn_status)
  VALUES (sol_network_id, usdt_coin_id, 'Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB', 'active')
  ON CONFLICT (cn_coin_mint) DO UPDATE SET
    cn_network_id = EXCLUDED.cn_network_id,
    cn_coin_id = EXCLUDED.cn_coin_id,
    cn_status = EXCLUDED.cn_status;

  -- Insert BITT coin_network (temporary mint address)
  -- Note: Using 'ABCD' as temporary value. This should be updated with actual mint address later.
  -- First, delete any existing coin_network for BITT on Solana to avoid conflicts
  DELETE FROM coin_networks 
  WHERE cn_coin_id = bitt_coin_id AND cn_network_id = sol_network_id;
  
  INSERT INTO coin_networks (cn_network_id, cn_coin_id, cn_coin_mint, cn_status)
  VALUES (sol_network_id, bitt_coin_id, 'ABCD', 'active')
  ON CONFLICT (cn_coin_mint) DO UPDATE SET
    cn_network_id = EXCLUDED.cn_network_id,
    cn_coin_id = EXCLUDED.cn_coin_id,
    cn_status = EXCLUDED.cn_status;

  -- Insert VOICE coin_network (temporary mint address)
  -- Note: Using 'ABCE' as temporary value. This should be updated with actual mint address later.
  -- First, delete any existing coin_network for VOICE on Solana to avoid conflicts
  DELETE FROM coin_networks 
  WHERE cn_coin_id = voice_coin_id AND cn_network_id = sol_network_id;
  
  INSERT INTO coin_networks (cn_network_id, cn_coin_id, cn_coin_mint, cn_status)
  VALUES (sol_network_id, voice_coin_id, 'ABCE', 'active')
  ON CONFLICT (cn_coin_mint) DO UPDATE SET
    cn_network_id = EXCLUDED.cn_network_id,
    cn_coin_id = EXCLUDED.cn_coin_id,
    cn_status = EXCLUDED.cn_status;

  RAISE NOTICE 'Successfully created coin_networks for Solana network';
END $$;

-- ============================================
-- VERIFICATION QUERIES
-- ============================================

-- Verify coins created
SELECT 
  coin_id,
  coin_name,
  coin_symbol,
  coin_buy,
  coin_withdraw,
  coin_status
FROM coins
WHERE coin_symbol IN ('SOL', 'USDT', 'BITT', 'VOICE')
ORDER BY coin_id;

-- Verify network created
SELECT 
  net_id,
  net_name,
  net_symbol,
  net_scan,
  net_status
FROM networks
WHERE net_symbol = 'SOL';

-- Verify coin_networks created
SELECT 
  cn.cn_id,
  c.coin_symbol,
  n.net_symbol,
  cn.cn_coin_mint,
  cn.cn_status
FROM coin_networks cn
JOIN coins c ON cn.cn_coin_id = c.coin_id
JOIN networks n ON cn.cn_network_id = n.net_id
WHERE n.net_symbol = 'SOL'
ORDER BY c.coin_symbol;

