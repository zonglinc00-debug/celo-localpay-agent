// LocalPay Agent CLI.
//   node dist/src/cli.js keygen
//   node dist/src/cli.js preview --sell USDT --buy cNGN --amount 1
//   node dist/src/cli.js payout --recipient 0x... --amount 1 --currency cNGN [--execute]
//   node dist/src/cli.js balance [--address 0x...]
//   node dist/src/cli.js register [--agent-uri <url>]
//   node dist/src/cli.js finalize --agent-id <n>
//   node dist/src/cli.js verify-tag --hash 0x...
//
// Env: TAKER_PRIVATE_KEY (agent wallet, required for payout/register),
// CELO_RPC_URL (optional), ATTRIBUTION_CODE (optional, comma-separated).
// The private key is NEVER written to disk by this program.
import { promises as fs } from 'node:fs';
import {
  createPublicClient,
  createWalletClient,
  formatUnits,
  http,
  isAddress,
  type Hex,
} from 'viem';
import { celo } from 'viem/chains';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import {
  CHAIN_ID,
  TOKENS,
  rpcUrl,
  type AgentPublicClient,
  type AgentWalletClient,
} from './config.js';
import { assertCodeMatches, derivedCode, verifyTag } from './attribution.js';
import { planPayout, runPayout, type PayoutJob } from './payout.js';
import { previewQuote } from './textile.js';
import {
  REGISTRATION_FILE_URL,
  buildRegistrationFile,
  getAgentWallet,
  registerAgent,
  setAgentURI,
} from './register8004.js';

function clients(): { publicClient: AgentPublicClient } {
  // Celo's chain type carries CIP-42/64 transaction shapes; the modules take
  // the generic client type, so cast once here.
  const publicClient = createPublicClient({
    chain: celo,
    transport: http(rpcUrl()),
  }) as unknown as AgentPublicClient;
  return { publicClient };
}

function account() {
  const pk = process.env.TAKER_PRIVATE_KEY as Hex | undefined;
  if (!pk) {
    throw new Error(
      'TAKER_PRIVATE_KEY is not set. Run `node dist/src/cli.js keygen` once, ' +
        'fund that fresh wallet, and export the key (never commit it).',
    );
  }
  return privateKeyToAccount(pk);
}

function walletClients() {
  const { publicClient } = clients();
  const acc = account();
  const walletClient = createWalletClient({
    account: acc,
    chain: celo,
    transport: http(rpcUrl()),
  }) as unknown as AgentWalletClient;
  return { publicClient, walletClient, account: acc };
}

function flag(argv: string[], name: string): string | undefined {
  const i = argv.indexOf(`--${name}`);
  return i >= 0 && i + 1 < argv.length ? argv[i + 1] : undefined;
}

async function main(): Promise<void> {
  const [cmd, ...rest] = process.argv.slice(2);
  assertCodeMatches();

  if (cmd === 'keygen') {
    const pk = generatePrivateKey();
    const acc = privateKeyToAccount(pk);
    console.log('Fresh agent wallet (save the private key somewhere safe, e.g. secure storage):');
    console.log(`  address:     ${acc.address}`);
    console.log(`  private key: ${pk}`);
    console.log('Fund it from the hackathon faucets (see SUBMISSION.md): 0.25 CELO for gas,');
    console.log('and note a mainnet swap needs at least $1 of USDT — the USDT faucet only');
    console.log('gives 0.10 per claim, so the demo swap needs ~$1 of real USDT.');
    return;
  }

  if (cmd === 'preview') {
    const sell = (flag(rest, 'sell') ?? 'USDT') as keyof typeof TOKENS;
    const buy = (flag(rest, 'buy') ?? 'cNGN') as keyof typeof TOKENS;
    const amount = flag(rest, 'amount') ?? '1';
    const { parseUnits } = await import('viem');
    const res = await previewQuote({
      chainId: CHAIN_ID,
      sellToken: TOKENS[sell].address as Hex,
      buyToken: TOKENS[buy].address as Hex,
      sellAmount: parseUnits(amount, TOKENS[sell].decimals),
    });
    console.log(JSON.stringify(res, null, 2));
    return;
  }

  if (cmd === 'payout') {
    const recipient = flag(rest, 'recipient');
    const amount = flag(rest, 'amount') ?? '1';
    const currency = (flag(rest, 'currency') ?? 'cNGN') as PayoutJob['currency'];
    const execute = rest.includes('--execute');
    if (!recipient || !isAddress(recipient)) {
      throw new Error('payout needs --recipient 0x... (a valid address)');
    }
    const job: PayoutJob = { recipient: recipient as Hex, amountUsdt: amount, currency };
    if (!execute) {
      const { preview } = await planPayout(job);
      console.log('DRY RUN — nothing broadcast. Firm quote would be:');
      console.log(
        `  sell ${job.amountUsdt} USDT -> buy ${formatUnits(BigInt(preview.buyAmount), TOKENS[currency].decimals)} ${currency} ` +
          `(fee ${formatUnits(BigInt(preview.feeAmount), TOKENS.USDT.decimals)} USDT, rateRay ${preview.rateRay})`,
      );
      console.log('Re-run with --execute to broadcast (needs TAKER_PRIVATE_KEY + funds).');
      return;
    }
    const { publicClient, walletClient, account: acc } = walletClients();
    const receipt = await runPayout({
      job,
      account: acc,
      publicClient,
      walletClient,
      dryRun: false,
    });
    console.log(JSON.stringify(receipt, null, 2));
    return;
  }

  if (cmd === 'balance') {
    const { publicClient } = clients();
    const address = (flag(rest, 'address') ?? account().address) as Hex;
    const { erc20Abi } = await import('viem');
    const celoBal = await publicClient.getBalance({ address });
    const read = (token: Hex) =>
      publicClient.readContract({
        address: token,
        abi: erc20Abi,
        functionName: 'balanceOf',
        args: [address],
      }) as Promise<bigint>;
    const usdt = await read(TOKENS.USDT.address as Hex);
    const cngn = await read(TOKENS.cNGN.address as Hex);
    console.log(`address: ${address}`);
    console.log(`  CELO: ${formatUnits(celoBal, 18)}`);
    console.log(`  USDT: ${formatUnits(usdt, 6)}`);
    console.log(`  cNGN: ${formatUnits(cngn, 6)}`);
    return;
  }

  if (cmd === 'register') {
    const agentURI = flag(rest, 'agent-uri') ?? REGISTRATION_FILE_URL;
    const { publicClient, walletClient } = walletClients();
    console.log(`Registering agent with agentURI ${agentURI} ...`);
    const { agentId, txHash } = await registerAgent({ walletClient, publicClient, agentURI });
    console.log(`Registered! agentId=${agentId} tx=${txHash}`);
    console.log('Next: update agent-registration.json with this agentId, push it, then run:');
    console.log(`  node dist/src/cli.js finalize --agent-id ${agentId}`);
    return;
  }

  if (cmd === 'finalize') {
    const id = flag(rest, 'agent-id');
    if (!id) throw new Error('finalize needs --agent-id <n>');
    const agentId = BigInt(id);
    const { publicClient, walletClient, account: acc } = walletClients();
    const file = buildRegistrationFile({ agentWallet: acc.address, agentId: Number(agentId) });
    await fs.writeFile('agent-registration.json', JSON.stringify(file, null, 2) + '\n');
    console.log('agent-registration.json updated with the agentId. Commit + push it now,');
    console.log('then the on-chain pointer is set:');
    const hash = await setAgentURI({
      walletClient,
      publicClient,
      agentId,
      newURI: REGISTRATION_FILE_URL,
    });
    console.log(`setAgentURI tx=${hash}`);
    const wallet = await getAgentWallet(publicClient, agentId);
    console.log(`registry agentWallet for #${agentId}: ${wallet}`);
    return;
  }

  if (cmd === 'verify-tag') {
    const hash = flag(rest, 'hash');
    if (!hash) throw new Error('verify-tag needs --hash 0x...');
    const { publicClient } = clients();
    const res = await verifyTag(publicClient, hash as Hex);
    console.log(res === null ? 'no attribution tag on this tx' : JSON.stringify(res));
    return;
  }

  console.log(`LocalPay Agent — attribution code ${derivedCode()}`);
  console.log('commands: keygen | preview | payout | balance | register | finalize | verify-tag');
  console.log('See README.md and SUBMISSION.md for the full flow.');
}

main().catch((err) => {
  console.error(`error: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
});
