// The payout job: a client pays in USDT, the agent converts on Textile FX
// to the worker's local stablecoin, then pays the worker out on Celo mainnet.
// Every transaction the agent sends carries our ERC-8021 attribution tag.
//
// Demo job for the hackathon (see SUBMISSION.md): the client is the user,
// the worker/recipient is the user's own wallet, $1 USDT -> cNGN.
import { promises as fs } from 'node:fs';
import {
  encodeFunctionData,
  erc20Abi,
  isAddress,
  parseUnits,
  type Hex,
} from 'viem';
import type { PrivateKeyAccount } from 'viem/accounts';
import {
  CHAIN_ID,
  MIN_SWAP_NOTIONAL_USD,
  TOKENS,
  type AgentPublicClient,
  type AgentWalletClient,
  type LocalCurrency,
} from './config.js';
import { withTag } from './attribution.js';
import {
  approveIfNeeded,
  executeSwap,
  getRfqStatus,
  previewQuote,
  reportTx,
  requestFirmQuote,
  type RfqQuote,
} from './textile.js';

export interface PayoutJob {
  recipient: Hex;
  amountUsdt: string; // human units, e.g. "1"
  currency: LocalCurrency;
  memo?: string;
}

export interface PayoutReceipt {
  job: PayoutJob;
  dryRun: boolean;
  rfqId: string;
  sellAmount: string;
  buyAmount: string;
  feeAmount: string;
  rateRay: string;
  approvalTx: Hex | null;
  swapTx: Hex | null;
  payoutTx: Hex | null;
  status: string;
  at: string;
}

const SELL = TOKENS.USDT;

function buyToken(currency: LocalCurrency) {
  return TOKENS[currency];
}

export function validateJob(job: PayoutJob): void {
  if (!isAddress(job.recipient)) {
    throw new Error(`recipient is not an address: ${job.recipient}`);
  }
  const amount = Number(job.amountUsdt);
  if (!Number.isFinite(amount) || amount <= 0) {
    throw new Error(`amountUsdt must be a positive number: ${job.amountUsdt}`);
  }
  if (amount < MIN_SWAP_NOTIONAL_USD) {
    throw new Error(
      `amount $${job.amountUsdt} is below the Textile mainnet minimum of $${MIN_SWAP_NOTIONAL_USD} notional`,
    );
  }
  if (!(job.currency in TOKENS)) {
    throw new Error(`unsupported local currency: ${job.currency}`);
  }
}

/** Dry-run plan: quote the swap without broadcasting anything. */
export async function planPayout(job: PayoutJob): Promise<{
  preview: { sellAmount: string; buyAmount: string; feeAmount: string; rateRay: string };
}> {
  validateJob(job);
  const sellAmount = parseUnits(job.amountUsdt, SELL.decimals);
  const preview = await previewQuote({
    chainId: CHAIN_ID,
    sellToken: SELL.address as Hex,
    buyToken: buyToken(job.currency).address as Hex,
    sellAmount,
  });
  if (preview.status !== 'preview') {
    throw new Error(`no preview available: ${preview.reason ?? preview.status}`);
  }
  return { preview };
}

/** Full job. dryRun=true stops after the firm quote (nothing broadcast). */
export async function runPayout(args: {
  job: PayoutJob;
  account: PrivateKeyAccount;
  publicClient: AgentPublicClient;
  walletClient: AgentWalletClient;
  dryRun: boolean;
  outDir?: string;
}): Promise<PayoutReceipt> {
  const { job, account, publicClient, walletClient, dryRun } = args;
  validateJob(job);
  const outDir = args.outDir ?? 'receipts';
  const sellAmount = parseUnits(job.amountUsdt, SELL.decimals);
  const buy = buyToken(job.currency);

  const quote: RfqQuote = await requestFirmQuote({
    chainId: CHAIN_ID,
    sellToken: SELL.address as Hex,
    buyToken: buy.address as Hex,
    sellAmount,
    taker: account.address,
    account,
  });

  const receipt: PayoutReceipt = {
    job,
    dryRun,
    rfqId: quote.rfqId,
    sellAmount: quote.sellAmount,
    buyAmount: quote.buyAmount,
    feeAmount: quote.feeAmount,
    rateRay: quote.rateRay,
    approvalTx: null,
    swapTx: null,
    payoutTx: null,
    status: dryRun ? 'quoted-dry-run' : 'quoted',
    at: new Date().toISOString(),
  };
  if (dryRun) return receipt;

  // 1. Approve takerPays to the reactor, wait for the receipt.
  receipt.approvalTx = await approveIfNeeded({
    publicClient,
    walletClient,
    sellToken: SELL.address as Hex,
    reactor: quote.reactor,
    taker: account.address,
    takerPays: BigInt(quote.takerPays),
  });

  // 2. Swap (attribution-tagged), wait, report to Textile, confirm filled.
  const swapTx = await executeSwap({ walletClient, quote });
  receipt.swapTx = swapTx;
  await publicClient.waitForTransactionReceipt({ hash: swapTx });
  await reportTx(quote.rfqId, quote.claimToken, swapTx);
  const filled = await getRfqStatus(quote.rfqId, quote.claimToken);
  receipt.status = filled.status;

  // 3. Pay the worker out in the local stablecoin (attribution-tagged).
  const payoutAmount = BigInt(quote.buyAmount);
  const payoutTx = await walletClient.sendTransaction({
    to: buy.address as Hex,
    data: withTag(
      encodeFunctionData({
        abi: erc20Abi,
        functionName: 'transfer',
        args: [job.recipient, payoutAmount],
      }),
    ),
    value: 0n,
  });
  receipt.payoutTx = payoutTx;
  await publicClient.waitForTransactionReceipt({ hash: payoutTx });
  receipt.status = 'paid';

  await fs.mkdir(outDir, { recursive: true });
  await fs.writeFile(
    `${outDir}/payout-${quote.rfqId}.json`,
    JSON.stringify(receipt, null, 2),
  );
  return receipt;
}
