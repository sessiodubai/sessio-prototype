import { loadEnv } from './env';
loadEnv();
import { verifyPersistence } from './persistence';

(async () => {
  const result = await verifyPersistence();
  if (result.ok) {
    console.log('[ok] Firestore is connected. Audit trail and proposals will persist.');
    console.log('     ' + result.detail);
    process.exit(0);
  }
  console.log('[not connected] Running in memory mode.');
  console.log('     ' + result.detail);
  process.exit(1);
})();
