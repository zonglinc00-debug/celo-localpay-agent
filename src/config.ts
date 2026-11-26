// LocalPay Agent — configuration.
import type { Account, Chain, PublicClient, Transport, WalletClient } from 'viem';

/** Generic client types shared by the modules (avoids Celo CIP-42/64 typing friction). */
export type AgentPublicClient = PublicClient<Transport, Chain, Account>;
export type AgentWalletClient = WalletClient<Transport, Chain, Account>;
// All chain facts verified against the official sources on 2026-11-26:
//  - token addresses + Textile reactor: loops.house/agents-open-for-business
//  - ERC-8004 Identity Registry address: docs.celo.org/build-on-celo/build-with-ai/8004
//  - Textile RFQ API: fx-docs.textilecredit.com/api/v2/rfq
//  - attribution tag: github.com/celo-org/attribution-tags (BUILDERS.md)

export const CHAIN_ID = 42220; // Celo mainnet
export const TEXTILE_API = 'https://api.textilecredit.com/v2';

export const TOKENS = {
  USDT: {
    address: '0x48065fbBE25f71C9282ddf5e1cD6D6A887483D5e',
    symbol: 'USDT',
    decimals: 6,
  },
  cNGN: {
    address: '0xF6829D7393dAe24509eb1E52eE8e572e2E271a4f',
    symbol: 'cNGN',
    decimals: 6,
  },
  IDRX: {
    address: '0x18Bc5bcC660cf2B9cE3cd51a404aFe1a0cBD3C22',
    symbol: 'IDRX',
    decimals: 2,
  },
  wBRL: {
    address: '0xD76f5Faf6888e24D9F04Bf92a0c8B921FE4390e0',
    symbol: 'wBRL',
    decimals: 18,
  },
  wARS: {
    address: '0x0DC4F92879B7670e5f4e4e6e3c801D229129D90D',
    symbol: 'wARS',
    decimals: 18,
  },
  wMXN: {
    address: '0x337E7456B420bD3481e7FA61fA9850343d610d34',
    symbol: 'wMXN',
    decimals: 18,
  },
  wCOP: {
    address: '0x8a1D45e102e886510e891d2Ec656a708991e2D76',
    symbol: 'wCOP',
    decimals: 18,
  },
} as const;

export type LocalCurrency = 'cNGN' | 'IDRX' | 'wBRL' | 'wARS' | 'wMXN' | 'wCOP';

/** Textile LimitOrderReactor on Celo mainnet (from the hackathon page). */
export const TEXTILE_REACTOR = '0xa9AA0a64769cBed4d3B1Ceb4Df01CdE915C235b3';

/** ERC-8004 Identity Registry on Celo mainnet. */
export const IDENTITY_REGISTRY = '0x8004A169FB4a3325136EB29fA0ceB6D2e539a432';

/** ERC-8004 agentRegistry string for this chain + registry. */
export const AGENT_REGISTRY = `eip155:${CHAIN_ID}:${IDENTITY_REGISTRY}`;

/** GitHub repo slug of this project. The attribution code is derived from it. */
export const REPO_SLUG = 'zonglinc00-debug/celo-localpay-agent';

/**
 * Attribution code for this project, derived from the repo slug with
 * codeFromRepo() (sha256, first 12 hex chars). Verified: sha256 of the
 * slug starts with 53aba9f0b0c0.
 * If Loops assigns a different code at registration, set ATTRIBUTION_CODE
 * to a comma-separated list containing BOTH codes.
 */
export const DEFAULT_ATTRIBUTION_CODE = 'celo_53aba9f0b0c0';

/** Textile RFQ minimum notional on mainnet (default $1). */
export const MIN_SWAP_NOTIONAL_USD = 1;

/** Default public RPCs for Celo mainnet. Override with CELO_RPC_URL. */
export const DEFAULT_RPC_URLS = [
  'https://forno.celo.org',
  'https://1rpc.io/celo',
  'https://rpc.ankr.com/celo',
];

export function rpcUrl(): string {
  return process.env.CELO_RPC_URL ?? DEFAULT_RPC_URLS[0];
}

export function attributionCodes(): string[] {
  const raw = process.env.ATTRIBUTION_CODE?.trim();
  if (raw) return raw.split(',').map((s) => s.trim()).filter(Boolean);
  return [DEFAULT_ATTRIBUTION_CODE];
}
