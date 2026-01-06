-- Set starting value for uwn_id sequence in use_wallet_networks table
-- This will make the next auto-generated uwn_id start from 142857

-- Check if sequence exists, if not create it
DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_sequences WHERE sequencename = 'use_wallet_networks_uwn_id_seq') THEN
        -- If sequence doesn't exist, create it
        CREATE SEQUENCE use_wallet_networks_uwn_id_seq;
        -- Set it as default for the column
        ALTER TABLE use_wallet_networks ALTER COLUMN uwn_id SET DEFAULT nextval('use_wallet_networks_uwn_id_seq');
    END IF;
END $$;

-- Get the current maximum uwn_id value
DO $$
DECLARE
    max_id INTEGER;
    target_value INTEGER := 142857;
BEGIN
    -- Get the maximum existing uwn_id, or 0 if table is empty
    SELECT COALESCE(MAX(uwn_id), 0) INTO max_id FROM use_wallet_networks;
    
    -- Set sequence to the higher value between target (142857) and max_id + 1
    -- This ensures no conflicts with existing data
    IF max_id >= target_value THEN
        -- If max_id is higher, set sequence to max_id + 1
        PERFORM setval('use_wallet_networks_uwn_id_seq', max_id + 1, false);
        RAISE NOTICE 'Table already has records. Sequence set to % (max_id + 1)', max_id + 1;
    ELSE
        -- Otherwise, set to target value
        PERFORM setval('use_wallet_networks_uwn_id_seq', target_value, false);
        RAISE NOTICE 'Sequence set to target value: %', target_value;
    END IF;
END $$;

-- Verify the current sequence value
SELECT 
    last_value AS current_sequence_value,
    (SELECT COALESCE(MAX(uwn_id), 0) FROM use_wallet_networks) AS max_existing_id
FROM use_wallet_networks_uwn_id_seq;

