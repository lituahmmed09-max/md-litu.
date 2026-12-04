// Firestore Rules Security Verification Spec (Dirty Dozen Test Cases)
export const DIRTY_DOZEN_CASES = [
  { name: 'Role escalation on user create', path: 'users/attacker', expected: 'PERMISSION_DENIED' },
  { name: 'Shadow field on user profile', path: 'users/attacker', expected: 'PERMISSION_DENIED' },
  { name: 'Self-approve deposit order', path: 'deposits/dep1', expected: 'PERMISSION_DENIED' },
  { name: 'Self-mark withdrawal paid', path: 'withdrawals/wd1', expected: 'PERMISSION_DENIED' },
  { name: 'Cross-user wallet mutation', path: 'users/victim', expected: 'PERMISSION_DENIED' },
  { name: 'Overwrite owner-locked WinGo round', path: 'wingoRounds/30s_123', expected: 'PERMISSION_DENIED' },
  { name: 'Delete immutable audit log', path: 'auditLogs/log1', expected: 'PERMISSION_DENIED' },
  { name: 'Non-admin promo code creation', path: 'promoCodes/FREE999', expected: 'PERMISSION_DENIED' },
  { name: 'Non-admin platform config edit', path: 'platformConfig/BD', expected: 'PERMISSION_DENIED' },
  { name: 'Non-admin user list query', path: 'users', expected: 'PERMISSION_DENIED' },
  { name: 'Read another user deposit', path: 'deposits/otherUserDep', expected: 'PERMISSION_DENIED' },
  { name: 'Oversized ID resource poisoning', path: 'users/' + 'A'.repeat(200), expected: 'PERMISSION_DENIED' }
];
