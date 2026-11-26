import test from 'node:test';
import assert from 'node:assert/strict';
import { isAddress } from 'viem';
import { fromDataSuffix } from '@celo/attribution-tags';
import {
  DEFAULT_ATTRIBUTION_CODE,
  IDENTITY_REGISTRY,
  REPO_SLUG,
  TEXTILE_REACTOR,
  TOKENS,
} from '../src/config.js';
import { attributionSuffix, derivedCode } from '../src/attribution.js';
import { validateJob } from '../src/payout.js';
import { AGENT_REGISTRY } from '../src/config.js';
import { buildRegistrationFile } from '../src/register8004.js';

test('attribution code derives from the repo slug', () => {
  assert.equal(derivedCode(), DEFAULT_ATTRIBUTION_CODE);
  assert.equal(derivedCode(), 'celo_53aba9f0b0c0');
});

test('attribution suffix round-trips through fromDataSuffix', () => {
  const decoded = fromDataSuffix(attributionSuffix());
  assert.ok(decoded);
  assert.deepEqual(decoded.codes, [DEFAULT_ATTRIBUTION_CODE]);
});

test('all configured addresses are valid', () => {
  for (const t of Object.values(TOKENS)) assert.ok(isAddress(t.address), t.symbol);
  assert.ok(isAddress(TEXTILE_REACTOR));
  assert.ok(isAddress(IDENTITY_REGISTRY));
});

test('agentRegistry string matches eip155:42220:<identity registry>', () => {
  assert.equal(AGENT_REGISTRY, `eip155:42220:${IDENTITY_REGISTRY}`);
});

test('registration file: no registrations before minting', () => {
  const f = buildRegistrationFile({ agentWallet: '0x0000000000000000000000000000000000000001' });
  assert.equal(f.type, 'https://eips.ethereum.org/EIPS/eip-8004#registration-v1');
  assert.deepEqual(f.registrations, []);
  assert.equal(f.active, true);
});

test('registration file: registrations filled after minting', () => {
  const f = buildRegistrationFile({
    agentWallet: '0x0000000000000000000000000000000000000001',
    agentId: 42,
  });
  assert.deepEqual(f.registrations, [{ agentId: 42, agentRegistry: AGENT_REGISTRY }]);
});

test('validateJob rejects a bad recipient', () => {
  assert.throws(
    () => validateJob({ recipient: 'not-an-address' as never, amountUsdt: '1', currency: 'cNGN' }),
    /not an address/,
  );
});

test('validateJob rejects amounts below the $1 Textile minimum', () => {
  assert.throws(
    () =>
      validateJob({
        recipient: '0x0000000000000000000000000000000000000001',
        amountUsdt: '0.1',
        currency: 'cNGN',
      }),
    /below the Textile mainnet minimum/,
  );
});

test('validateJob rejects an unknown currency', () => {
  assert.throws(
    () =>
      validateJob({
        recipient: '0x0000000000000000000000000000000000000001',
        amountUsdt: '1',
        currency: 'XXX' as never,
      }),
    /unsupported local currency/,
  );
});

test('validateJob accepts a good job', () => {
  validateJob({
    recipient: '0xE24342D77E6Dd02bfa14C153C5B529Bc46564ffC',
    amountUsdt: '1',
    currency: 'cNGN',
  });
});
