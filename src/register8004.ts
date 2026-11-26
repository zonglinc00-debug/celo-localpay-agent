// ERC-8004 agent identity (EIP-8004, verified against eips.ethereum.org and
// docs.celo.org/build-on-celo/build-with-ai/8004 on 2026-11-26).
//
// Order of operations (per the Celo guide): publish the registration file
// WITHOUT `registrations` -> register() -> read the agentId from the
// `Registered` event on the receipt -> update the file with the ID -> push
// the file -> setAgentURI(agentId, same URL). The file lives in this repo
// at agent-registration.json and is served from its raw GitHub URL.
import { decodeEventLog, type Hex } from 'viem';
import {
  AGENT_REGISTRY,
  IDENTITY_REGISTRY,
  REPO_SLUG,
  type AgentPublicClient,
  type AgentWalletClient,
} from './config.js';

export const IDENTITY_REGISTRY_ABI = [
  {
    type: 'function',
    name: 'register',
    stateMutability: 'nonpayable',
    inputs: [{ name: 'agentURI', type: 'string' }],
    outputs: [{ name: 'agentId', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'setAgentURI',
    stateMutability: 'nonpayable',
    inputs: [
      { name: 'agentId', type: 'uint256' },
      { name: 'newURI', type: 'string' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'getAgentWallet',
    stateMutability: 'view',
    inputs: [{ name: 'agentId', type: 'uint256' }],
    outputs: [{ name: '', type: 'address' }],
  },
  {
    type: 'event',
    name: 'Registered',
    inputs: [
      { name: 'agentId', type: 'uint256', indexed: true },
      { name: 'agentURI', type: 'string', indexed: false },
      { name: 'owner', type: 'address', indexed: true },
    ],
  },
] as const;

export const REGISTRATION_FILE_URL = `https://raw.githubusercontent.com/${REPO_SLUG}/main/agent-registration.json`;

export interface RegistrationFile {
  type: string;
  name: string;
  description: string;
  image: string;
  services: { name: string; endpoint: string; version?: string }[];
  x402Support: boolean;
  active: boolean;
  registrations: { agentId: number; agentRegistry: string }[];
  supportedTrust: string[];
}

export function buildRegistrationFile(args: {
  agentWallet: Hex;
  agentId?: number;
}): RegistrationFile {
  return {
    type: 'https://eips.ethereum.org/EIPS/eip-8004#registration-v1',
    name: 'LocalPay Agent',
    description:
      'Pays workers in their local stablecoin on Celo mainnet: a client pays USDT, the agent converts on Textile FX and pays out cNGN / IDRX / wBRL. Built for the Agents Open for Business hackathon (Stablecoin Corridors track).',
    image: '',
    services: [
      { name: 'web', endpoint: `https://github.com/${REPO_SLUG}` },
      { name: 'wallet', endpoint: args.agentWallet },
    ],
    x402Support: false,
    active: true,
    registrations:
      args.agentId === undefined
        ? []
        : [{ agentId: args.agentId, agentRegistry: AGENT_REGISTRY }],
    supportedTrust: ['reputation'],
  };
}

/** Step 1: mint the agent NFT. Returns the agentId from the Registered event. */
export async function registerAgent(args: {
  walletClient: AgentWalletClient;
  publicClient: AgentPublicClient;
  agentURI: string;
}): Promise<{ agentId: bigint; txHash: Hex }> {
  const { walletClient, publicClient, agentURI } = args;
  const hash = await walletClient.writeContract({
    address: IDENTITY_REGISTRY as Hex,
    abi: IDENTITY_REGISTRY_ABI,
    functionName: 'register',
    args: [agentURI],
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  for (const log of receipt.logs) {
    try {
      const decoded = decodeEventLog({
        abi: IDENTITY_REGISTRY_ABI,
        data: log.data,
        topics: log.topics,
      });
      if (decoded.eventName === 'Registered') {
        const agentId = (decoded.args as unknown as { agentId: bigint }).agentId;
        return { agentId, txHash: hash };
      }
    } catch {
      // Not our event; keep scanning.
    }
  }
  throw new Error(`Registered event not found in receipt ${hash}`);
}

/** Step 2 (after the updated file is pushed): point the registry at it. */
export async function setAgentURI(args: {
  walletClient: AgentWalletClient;
  publicClient: AgentPublicClient;
  agentId: bigint;
  newURI: string;
}): Promise<Hex> {
  const hash = await args.walletClient.writeContract({
    address: IDENTITY_REGISTRY as Hex,
    abi: IDENTITY_REGISTRY_ABI,
    functionName: 'setAgentURI',
    args: [args.agentId, args.newURI],
  });
  await args.publicClient.waitForTransactionReceipt({ hash });
  return hash;
}

/** Read the wallet the registry has on file for an agent. */
export async function getAgentWallet(
  publicClient: AgentPublicClient,
  agentId: bigint,
): Promise<Hex> {
  return publicClient.readContract({
    address: IDENTITY_REGISTRY as Hex,
    abi: IDENTITY_REGISTRY_ABI,
    functionName: 'getAgentWallet',
    args: [agentId],
  }) as Promise<Hex>;
}
