import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { config } from 'dotenv';
import { join } from 'path';
import * as bip39 from 'bip39';
import { derivePath } from 'ed25519-hd-key';
import { Keypair } from '@solana/web3.js';
import { User } from '../entities/user.entity';
import { UserLoginLog } from '../entities/user-login-log.entity';
import { Notification, NotificationType } from '../entities/notification.entity';
import { UserLog, UserLogType, UserLogLevel } from '../entities/user-log.entity';
import { UseWalletNetwork } from '../../wallets/entities/use-wallet-network.entity';
import { ActiveWalletTracker } from '../../wallets/entities/active-wallet-tracker.entity';
import { Network } from '../../settings/entities/network.entity';

// Load environment variables
config();

/**
 * Script to create a user with all related tables
 * Email: a@a.a
 * Password: 123aA@
 * 
 * This script follows the same logic as the login/registration flow:
 * 1. Create User if not exists
 * 2. Create UserLoginLog with password
 * 3. Create Wallet Network for default network (SOL)
 * 4. Create ActiveWalletTracker
 * 5. Create Notification and UserLog entries
 */
async function createUser() {
  // Database configuration from environment variables
  // Get entities path - need to go up from scripts folder to src folder
  const entitiesPath = join(__dirname, '../../**/*.entity{.ts,.js}');
  
  const dataSource = new DataSource({
    type: 'postgres',
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '5432'),
    username: process.env.DB_USERNAME || 'postgres',
    password: process.env.DB_PASSWORD || 'postgres',
    database: process.env.DB_DATABASE || 'my_project',
    entities: [entitiesPath],
    synchronize: false, // Don't auto-sync, we're just inserting data
    logging: true, // Enable logging to see what's happening
  });

  try {
    console.log('🔌 Connecting to database...');
    await dataSource.initialize();
    console.log('✅ Database connected successfully');

    const email = 'a@a.a';
    const password = '123aA@';

    // Validate email format
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email)) {
      throw new Error('Invalid email format');
    }

    // Validate password: tối thiểu 6 ký tự, có ít nhất 1 ký tự viết hoa, 1 ký tự viết thường, 1 ký tự số và 1 ký tự đặc biệt
    if (password.length < 6) {
      throw new Error('Password must be at least 6 characters');
    }
    const hasUpperCase = /[A-Z]/.test(password);
    const hasLowerCase = /[a-z]/.test(password);
    const hasNumber = /\d/.test(password);
    const hasSpecialChar = /[@$!%*?&]/.test(password);
    
    if (!hasUpperCase || !hasLowerCase || !hasNumber || !hasSpecialChar) {
      throw new Error(
        'Password must have at least 1 uppercase letter, 1 lowercase letter, 1 number, and 1 special character',
      );
    }

    console.log(`\n📝 Creating user with email: ${email}`);

    // Get repositories
    const userRepository = dataSource.getRepository(User);
    const userLoginLogRepository = dataSource.getRepository(UserLoginLog);
    const notificationRepository = dataSource.getRepository(Notification);
    const userLogRepository = dataSource.getRepository(UserLog);
    const useWalletNetworkRepository = dataSource.getRepository(UseWalletNetwork);
    const activeWalletTrackerRepository = dataSource.getRepository(ActiveWalletTracker);
    const networkRepository = dataSource.getRepository(Network);

    // Step 1: Check if user already exists
    let user = await userRepository.findOne({
      where: { uemail: email },
    });

    if (user) {
      console.log(`⚠️  User with email ${email} already exists (ID: ${user.uid})`);
      console.log('   Updating user instead of creating new one...');
    } else {
      // Step 2: Create new user (following login logic)
      console.log('   Creating new user...');
      user = userRepository.create({
        uemail: email,
        uname: null,
        ubittuid: null,
      });
      user = await userRepository.save(user);
      console.log(`✅ User created successfully (ID: ${user.uid})`);
    }

    // Step 3: Create UserLoginLog (password is stored unencrypted as per login logic)
    console.log(`\n📝 Creating login log with password...`);
    const loginLog = userLoginLogRepository.create({
      ull_user_id: user.uid,
      ull_password: password,
    });
    await userLoginLogRepository.save(loginLog);
    console.log(`✅ Login log created successfully (ID: ${loginLog.ull_id})`);

    // Step 4: Create a sample Notification (optional)
    console.log(`\n📝 Creating sample notification...`);
    const notification = notificationRepository.create({
      notif_user_id: user.uid,
      notif_type: NotificationType.SYSTEM,
      notif_title: 'Welcome to Bittworld Swap',
      notif_message: 'Your account has been created successfully. Welcome to our platform!',
      notif_data: { type: 'account_created', email: email },
      notif_is_read: false,
    });
    await notificationRepository.save(notification);
    console.log(`✅ Notification created successfully (ID: ${notification.notif_id})`);

    // Step 5: Create Wallet Network for default network (SOL)
    console.log(`\n📝 Creating wallet network for Solana...`);
    
    // Find Solana network
    const solanaNetwork = await networkRepository.findOne({
      where: { net_symbol: 'SOL' },
    });

    let walletNetwork: UseWalletNetwork | null = null;

    if (!solanaNetwork) {
      console.log('⚠️  Solana network not found. Skipping wallet creation...');
    } else {
      // Check if wallet already exists
      walletNetwork = await useWalletNetworkRepository.findOne({
        where: {
          uwn_user_id: user.uid,
          uwn_network_id: solanaNetwork.net_id,
        },
      });

      if (walletNetwork) {
        console.log(`⚠️  Wallet network already exists for user (ID: ${walletNetwork.uwn_id})`);
      } else {
        // Get WALLET_SEED from environment
        const walletSeed = process.env.WALLET_SEED;
        if (!walletSeed) {
          console.log('⚠️  WALLET_SEED not found in environment. Skipping wallet creation...');
        } else if (!bip39.validateMnemonic(walletSeed)) {
          console.log('⚠️  WALLET_SEED is not a valid mnemonic. Skipping wallet creation...');
        } else {
          // Calculate path a, b, c from user_id (following WalletsService logic)
          const a = Math.floor(user.uid / 100000) % 100;
          const b = Math.floor(user.uid / 1000) % 100;
          const c = user.uid % 1000;

          // Create temporary wallet to get uwn_id
          const tempWallet = useWalletNetworkRepository.create({
            uwn_user_id: user.uid,
            uwn_network_id: solanaNetwork.net_id,
            uwn_end_path: 0, // Temporary value
            uwn_public_key: '', // Temporary value
          });
          const savedWallet = await useWalletNetworkRepository.save(tempWallet);

          // Get d from last 3 digits of uwn_id
          const d = savedWallet.uwn_id % 1000;

          // Generate public key for Solana (following WalletsService logic)
          const seed = await bip39.mnemonicToSeed(walletSeed);
          const derivationPath = `m/44'/501'/0'/${a}'/${b}'/${c}'/${d}'`;
          const derived = derivePath(derivationPath, seed.toString('hex'));
          const keypair = Keypair.fromSeed(derived.key);
          const publicKey = keypair.publicKey.toBase58();

          // Update wallet with public_key and uwn_end_path
          savedWallet.uwn_public_key = publicKey;
          savedWallet.uwn_end_path = d;
          walletNetwork = await useWalletNetworkRepository.save(savedWallet);
          console.log(`✅ Wallet network created successfully (ID: ${walletNetwork.uwn_id}, Public Key: ${publicKey})`);

          // Step 6: Create ActiveWalletTracker
          console.log(`\n📝 Creating active wallet tracker...`);
          const now = new Date();
          const expiresAt = new Date(now.getTime() + 60 * 60 * 1000); // +1 hour

          const tracker = activeWalletTrackerRepository.create({
            uwn_id: walletNetwork.uwn_id,
            awt_last_accessed_at: now,
            awt_expires_at: expiresAt,
            awt_network_id: solanaNetwork.net_id,
            awt_user_id: user.uid,
            awt_address: publicKey,
          });
          await activeWalletTrackerRepository.save(tracker);
          console.log(`✅ Active wallet tracker created successfully (ID: ${tracker.awt_id})`);
        }
      }
    }

    // Step 7: Create a sample UserLog (optional)
    console.log(`\n📝 Creating sample user log...`);
    const userLog = userLogRepository.create({
      log_user_id: user.uid,
      log_type: UserLogType.LOGIN,
      log_level: UserLogLevel.INFO,
      log_title: 'User Account Created',
      log_message: `User account created with email: ${email}`,
      log_data: { email, created_via: 'script' },
      log_ip_address: '127.0.0.1',
      log_user_agent: 'create-user-script',
    });
    await userLogRepository.save(userLog);
    console.log(`✅ User log created successfully (ID: ${userLog.log_id})`);

    // Summary
    console.log('\n' + '='.repeat(60));
    console.log('✅ USER CREATION SUMMARY');
    console.log('='.repeat(60));
    console.log(`User ID: ${user.uid}`);
    console.log(`Email: ${user.uemail}`);
    console.log(`Password: ${password}`);
    console.log(`Created At: ${user.created_at}`);
    console.log(`\nRelated Records:`);
    console.log(`  - Login Logs: 1`);
    console.log(`  - Notifications: 1`);
    console.log(`  - User Logs: 1`);
    if (walletNetwork) {
      console.log(`  - Wallet Networks: 1 (Solana)`);
      console.log(`  - Active Wallet Trackers: 1`);
    }
    console.log('='.repeat(60));

  } catch (error) {
    console.error('❌ Error creating user:', error);
    throw error;
  } finally {
    // Close database connection
    if (dataSource.isInitialized) {
      await dataSource.destroy();
      console.log('\n🔌 Database connection closed');
    }
  }
}

// Run the script
createUser()
  .then(() => {
    console.log('\n✨ Script completed successfully!');
    process.exit(0);
  })
  .catch((error) => {
    console.error('\n💥 Script failed:', error);
    process.exit(1);
  });

