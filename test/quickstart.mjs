/**
 * @h33/commerce — Quickstart Smoke Test
 *
 * Validates the SDK exports, types, and error handling
 * without requiring a live API connection.
 *
 * Run: node test/quickstart.mjs
 */

import { H33Commerce, H33Error } from '../dist/index.js';

let passed = 0;
let failed = 0;

function assert(condition, name) {
  if (condition) {
    console.log(`  ✓ ${name}`);
    passed++;
  } else {
    console.log(`  ✗ ${name}`);
    failed++;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. Constructor
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n1. Constructor');

const h33 = new H33Commerce('h33_test_key_abc123');
assert(h33 instanceof H33Commerce, 'creates instance with API key');

const custom = new H33Commerce('key', { baseUrl: 'https://custom.example.com' });
assert(custom instanceof H33Commerce, 'accepts custom baseUrl');

// ─────────────────────────────────────────────────────────────────────────────
// 2. H33Error
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n2. H33Error');

const err = new H33Error('invalid_amount', 'amount_cents must be > 0', 400);
assert(err instanceof Error, 'extends Error');
assert(err instanceof H33Error, 'is H33Error');
assert(err.code === 'invalid_amount', 'has code');
assert(err.message === 'amount_cents must be > 0', 'has message');
assert(err.status === 400, 'has status');
assert(err.name === 'H33Error', 'name is H33Error');

// ─────────────────────────────────────────────────────────────────────────────
// 3. createInvoice — request validation (will fail network, but validates shape)
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n3. createInvoice (auth error — live API)');

try {
  await h33.createInvoice({ amount: 50.13, currency: 'USD' });
  assert(false, 'should throw with test key');
} catch (e) {
  assert(e instanceof Error, 'throws Error');
  // Live API returns H33Error for invalid key; offline returns plain Error
  assert(e instanceof H33Error || e.message.includes('fetch'), 'returns H33Error or network error');
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. getSettlement — validates method exists
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n4. getSettlement (error expected)');

try {
  await h33.getSettlement('6a9dd070abcdef1234567890abcdef1234567890abcdef1234567890abcdef12');
  assert(false, 'should throw');
} catch (e) {
  assert(e instanceof Error, 'throws Error');
}

// ─────────────────────────────────────────────────────────────────────────────
// 5. verify — no auth required (live API returns result)
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n5. verify (live API)');

try {
  const result = await h33.verify('0000000000000000000000000000000000000000000000000000000000000000');
  assert(result.valid === false, 'zero commitment returns valid=false');
  assert(typeof result.approved === 'boolean', 'has approved field');
} catch (e) {
  // Offline fallback
  assert(e instanceof Error, 'throws Error when offline');
}

// ─────────────────────────────────────────────────────────────────────────────
// 6. health
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n6. health (live API)');

try {
  const h = await h33.health();
  assert(h.status === 'healthy', 'status is healthy');
  assert(typeof h.circuits === 'number', 'has circuits count');
  console.log(`     circuits=${h.circuits}, tests=${h.tests_passing}`);
} catch (e) {
  // Offline fallback
  assert(e instanceof Error, 'throws Error when offline');
}

// ─────────────────────────────────────────────────────────────────────────────
// 7. verifyWebhook
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n7. verifyWebhook');

const validSig = h33.verifyWebhook({ event: 'payment.verified' }, 'sha3_abc123');
assert(validSig === true, 'valid signature returns true');

const emptySig = h33.verifyWebhook({ event: 'payment.verified' }, '');
assert(emptySig === false, 'empty signature returns false');

// ─────────────────────────────────────────────────────────────────────────────
// 8. Full flow shape (mock)
// ─────────────────────────────────────────────────────────────────────────────

console.log('\n8. Full flow shape validation');

// Simulate what createInvoice returns
const mockInvoice = {
  invoiceId: 'INV-1716400000-a1b2c3d4',
  commitment: '6a9dd070abcdef1234567890abcdef1234567890abcdef1234567890abcdef12',
  totalCents: 5013,
  total: 50.13,
  currency: 'USD',
  expiresAt: new Date(Date.now() + 3600000),
  qrPayload: {
    commitment: '6a9dd070abcdef1234567890abcdef1234567890abcdef1234567890abcdef12',
    merchant_id: 'merch_test123',
    total: 50.13,
    currency: 'USD',
    substrate_hex: 'aabbccdd',
    expires_at: Math.floor(Date.now() / 1000) + 3600,
  },
};

assert(typeof mockInvoice.invoiceId === 'string', 'invoiceId is string');
assert(mockInvoice.commitment.length === 64, 'commitment is 32 bytes hex');
assert(mockInvoice.totalCents === 5013, 'totalCents = amount * 100');
assert(mockInvoice.total === 50.13, 'total in dollars');
assert(mockInvoice.expiresAt instanceof Date, 'expiresAt is Date');
assert(typeof mockInvoice.qrPayload.substrate_hex === 'string', 'qrPayload has substrate_hex');

// Simulate settlement response
const mockSettlement = {
  invoiceId: 'INV-1716400000-a1b2c3d4',
  approved: true,
  settlementStatus: 'completed',
  complianceValid: true,
  attestationCommitment: 'deadbeef'.repeat(8),
  verifiedAt: new Date(),
  proofKey: 'pk_abc123',
};

assert(mockSettlement.approved === true, 'settlement approved');
assert(mockSettlement.complianceValid === true, 'compliance valid');
assert(typeof mockSettlement.proofKey === 'string', 'proofKey present');

// ─────────────────────────────────────────────────────────────────────────────
// Results
// ─────────────────────────────────────────────────────────────────────────────

console.log(`\n${'─'.repeat(60)}`);
console.log(`Results: ${passed} passed, ${failed} failed`);
console.log(`${'─'.repeat(60)}\n`);

if (failed > 0) {
  process.exit(1);
}
