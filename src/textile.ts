// Textile FX RFQ API v2 client (keyless path: no API key needed, quotes work
// with just a wallet). Docs: fx-docs.textilecredit.com/api/v2/rfq and
// /api/v2/authentication (proof of control).
//
// Flow: preview (free) -> request firm quote (signs TakerControl only if the
// server answers 401 proof_of_control_required) -> approve takerPays to the
// reactor -> re-check expiry -> broadcast transactions.swap (with our
// attribution suffix appended) -> POST /rfq/{id}/submit -> GET status.
import crypto from 'node:crypto';
import {
  encodeFunctionData,
  erc20Abi,
  toHex,
  type Hex,
} from 'viem';
import type { PrivateKeyAccount } from 'viem/accounts';
import { TEXTILE_API, type AgentPublicClient, type AgentWalletClient } from './config.js';
import { withTag } from './attribution.js';

export interface RfqQuote {
  rfqId: string;
  claimToken: string;
  status: string;
  sellAmount: string;
  buyAmount: string;
  feeAmount: string;
  takerPays: string;
  rateRay: string;
  expiresAt: string;
  orderDeadline: string;
  reactor: Hex;
  transactions: {
    approval: { to: Hex; data: Hex; value: string; chainId: number };
    swap: { to: Hex; data: Hex; value: string; chainId: number };
  };
}

export interface PreviewResult {
  status: string;
  sellAmount: string;
  buyAmount: string;
  feeAmount: string;
  takerPays: string;
  rateRay: string;
  reason?: string;
}

const FETCH_TIMEOUT_MS = 75_000;

async function postJson(
  path: string,
  body: unknown,
  opts: { claimToken?: string; apiKey?: string } = {},
): Promise<{ status: number; json: any }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (opts.claimToken) headers['X-Rfq-Claim'] = opts.claimToken;
  if (opts.apiKey) headers['Authorization'] = `Bearer ${opts.apiKey}`;
  const res = await fetch(`${TEXTILE_API}${path}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
}

/** Free indicative price. Needs no taker, no signature. */
export async function previewQuote(args: {
  chainId: number;
  sellToken: Hex;
  buyToken: Hex;
  sellAmount: bigint;
}): Promise<PreviewResult> {
  const { status, json } = await postJson('/rfq/preview', {
    chainId: args.chainId,
    sellToken: args.sellToken,
    buyToken: args.buyToken,
    sellAmount: args.sellAmount.toString(),
  });
  if (status !== 200) {
    throw new Error(`preview failed (HTTP ${status}): ${JSON.stringify(json)}`);
  }
  const d = json.data;
  return {
    status: d.status,
    sellAmount: d.sellAmount,
    buyAmount: d.buyAmount,
    feeAmount: d.feeAmount,
    takerPays: d.takerPays,
    rateRay: d.rateRay,
    reason: d.reason,
  };
}

/** EIP-712 TakerControl v1 proof that this wallet is ours. */
export async function signTakerControl(
  account: PrivateKeyAccount,
  chainId: number,
): Promise<{ nonce: Hex; issuedAt: number; signature: Hex }> {
  const nonce = toHex(crypto.randomBytes(32));
  const issuedAt = Date.now(); // Unix milliseconds
  const signature = await account.signTypedData({
    domain: { name: 'Textile Taker Control', version: '1', chainId },
    types: {
      TakerControl: [
        { name: 'taker', type: 'address' },
        { name: 'chainId', type: 'uint256' },
        { name: 'nonce', type: 'bytes32' },
        { name: 'issuedAt', type: 'uint256' },
      ],
    },
    primaryType: 'TakerControl',
    message: {
      taker: account.address,
      chainId: BigInt(chainId),
      nonce,
      issuedAt: BigInt(issuedAt),
    },
  });
  return { nonce, issuedAt, signature };
}

/**
 * Firm quote. Sends the request unsigned first; signs TakerControl only if
 * the server answers 401 proof_of_control_required (per the docs).
 */
export async function requestFirmQuote(args: {
  chainId: number;
  sellToken: Hex;
  buyToken: Hex;
  sellAmount: bigint;
  taker: Hex;
  account: PrivateKeyAccount;
}): Promise<RfqQuote> {
  const body: Record<string, unknown> = {
    chainId: args.chainId,
    sellToken: args.sellToken,
    buyToken: args.buyToken,
    sellAmount: args.sellAmount.toString(),
    taker: args.taker,
  };
  let { status, json } = await postJson('/rfq/request', body);
  if (status === 401 && json?.error?.details?.reason === 'proof_of_control_required') {
    const takerProof = await signTakerControl(args.account, args.chainId);
    ({ status, json } = await postJson('/rfq/request', { ...body, takerProof }));
  }
  if (status !== 200) {
    throw new Error(`firm quote failed (HTTP ${status}): ${JSON.stringify(json)}`);
  }
  const d = json.data;
  if (d.status === 'no_quote') {
    throw new Error(
      `no quote: ${d.reason ?? 'unknown'} (availableSellAmount=${d.availableSellAmount ?? 'n/a'})`,
    );
  }
  return {
    rfqId: d.rfqId,
    claimToken: d.claimToken,
    status: d.status,
    sellAmount: d.quote.sellAmount,
    buyAmount: d.quote.buyAmount,
    feeAmount: d.quote.feeAmount,
    takerPays: d.quote.takerPays,
    rateRay: d.quote.rateRay,
    expiresAt: d.quote.expiresAt,
    orderDeadline: d.quote.orderDeadline,
    reactor: d.quote.reactor as Hex,
    transactions: d.transactions,
  };
}

/** Approve takerPays of the sell token to the reactor, if not already allowed. */
export async function approveIfNeeded(args: {
  publicClient: AgentPublicClient;
  walletClient: AgentWalletClient;
  sellToken: Hex;
  reactor: Hex;
  taker: Hex;
  takerPays: bigint;
}): Promise<Hex | null> {
  const { publicClient, walletClient, sellToken, reactor, taker, takerPays } = args;
  const allowance = (await publicClient.readContract({
    address: sellToken,
    abi: erc20Abi,
    functionName: 'allowance',
    args: [taker, reactor],
  })) as bigint;
  if (allowance >= takerPays) return null;
  // USDT-style tokens reject approve(nonzero -> nonzero): reset first.
  if (allowance > 0n) {
    const resetHash = await walletClient.sendTransaction({
      to: sellToken,
      data: encodeFunctionData({
        abi: erc20Abi,
        functionName: 'approve',
        args: [reactor, 0n],
      }),
      value: 0n,
    });
    await publicClient.waitForTransactionReceipt({ hash: resetHash });
  }
  const approvalHash = await walletClient.sendTransaction({
    to: sellToken,
    data: encodeFunctionData({
      abi: erc20Abi,
      functionName: 'approve',
      args: [reactor, takerPays],
    }),
    value: 0n,
  });
  await publicClient.waitForTransactionReceipt({ hash: approvalHash });
  return approvalHash;
}

/** Broadcast the swap with our attribution suffix appended to the calldata. */
export async function executeSwap(args: {
  walletClient: AgentWalletClient;
  quote: RfqQuote;
}): Promise<Hex> {
  const { walletClient, quote } = args;
  if (Date.now() >= Date.parse(quote.expiresAt)) {
    throw new Error('quote expired during approval — request a new one');
  }
  const { swap } = quote.transactions;
  return walletClient.sendTransaction({
    to: swap.to,
    data: withTag(swap.data),
    value: BigInt(swap.value),
  });
}

/** Tell Textile which hash we broadcast (courtesy; settlement is on-chain). */
export async function reportTx(rfqId: string, claimToken: string, txHash: Hex): Promise<void> {
  const { status } = await postJson(
    `/rfq/${rfqId}/submit`,
    { txHash },
    { claimToken },
  );
  if (status !== 200) {
    // Non-fatal: the fill is detected on-chain either way.
    console.warn(`warn: Textile submit report returned HTTP ${status}`);
  }
}

export async function getRfqStatus(
  rfqId: string,
  claimToken: string,
): Promise<{ status: string; txHash?: string; filledAt?: string; failReason?: string }> {
  const res = await fetch(`${TEXTILE_API}/rfq/${rfqId}`, {
    headers: { 'X-Rfq-Claim': claimToken },
    signal: AbortSignal.timeout(30_000),
  });
  const json = (await res.json().catch(() => ({}))) as any;
  const d = json.data ?? {};
  return {
    status: d.status,
    txHash: d.txHash,
    filledAt: d.filledAt,
    failReason: d.failReason,
  };
}
