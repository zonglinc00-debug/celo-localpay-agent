# Submission checklist — Celo Agents Open for Business (Stablecoin Corridors)

- Competition: https://www.loops.house/agents-open-for-business
- Track: **Stablecoin Corridors** (1st $1,000 / 2nd $600 / 3rd $400)
- Prize pool: $5,000 total. Prizes paid in CELO at the USD equivalent.
- **Registration + submission close: 2026-12-07 09:00 GMT**
- Winners announced: 2026-12-11
- Repo (public): https://github.com/zonglinc00-debug/celo-localpay-agent
- Attribution code: `celo_53aba9f0b0c0` (derived from the repo slug)

## The entry in one line

**LocalPay Agent** — a client pays USDT, the agent converts on Textile FX and
pays the worker out in the local stablecoin (cNGN), on Celo mainnet, with
every transaction attribution-tagged and the agent registered on ERC-8004.

## Named user + real job done

- **User:** 宗麟 (Zonglin), the client. She wants $1 USDT converted to cNGN
  and paid to her own wallet — the first real payout this agent does.
- **Recipient (outside the team):** her EVM wallet
  `0xE24342D77E6Dd02bfa14C153C5B529Bc46564ffC` (the payout wallet; she is the
  client/user, not part of the build team).
- **Job:** `payout --recipient 0xE243…64ffC --amount 1 --currency cNGN
  --execute` → swap USDT→cNGN on Textile FX, then transfer the cNGN to her.
  Receipt JSON is written to `receipts/payout-<rfqId>.json`.

## Done already (2026-11-26, verified)

- [x] Code complete in the public repo; `tsc` clean; **10/10 unit tests pass**
- [x] Live Textile preview verified: 1 USDT → 1,439.57 cNGN, fee 0.000199 USDT (2 bps)
- [x] Payout dry-run verified (quotes only, nothing broadcast)
- [x] Attribution code derived + asserted in code; tag round-trips through the SDK
- [x] ERC-8004 registration file drafted (`agent-registration.json`)

## Still to do (operator steps — browser / wallet)

### 1. Register on Loops (ASAP — AskBots review round 2 is Dec 4)

- Open https://www.loops.house/agents-open-for-business, register the project:
  repo URL above, payout wallet `0xE24342D77E6Dd02bfa14C153C5B529Bc46564ffC`.
- Follow @Celo and @CeloDevs on X (rule requirement).
- If Loops assigns an attribution code at registration, add it alongside ours:
  set `ATTRIBUTION_CODE=celo_53aba9f0b0c0,<assigned-code>` when running the
  agent, so the assigned code is credited.

### 2. Claim the hackathon faucets (browser forms, until Dec 7, first-come-first-served)

- CELO faucet: https://app.faucetdrops.io/faucet/celo-agentic-hackathons-celo-3585
  — code `PM2M4C`, 0.25 CELO per claim (gas for deploys/transactions).
- USDT faucet: https://app.faucetdrops.io/faucet/celo-agentic-hackathons-usdt-c654
  — code `QXO4ND` (third character is the letter O), 0.10 USDT per claim.
- Claim **into the fresh agent wallet** (from `keygen`), not the payout wallet.

### 3. Fund the $1 swap (the one real-money decision)

The mainnet swap needs at least **$1 of USDT**; the faucet only gives 0.10.
Options, in order:

1. Send ~$1–2 of USDT (Celo mainnet) to the agent wallet from the user's own
   funds. The value is not lost — it is swapped to cNGN and paid out to her
   own wallet; only the 2 bps fee (~$0.0002) + gas is spent.
2. Try claiming the USDT faucet more than once (unverified whether repeat
   claims are allowed).
3. Move USDT from another chain with LI.FI Intents (see README §Funding) —
   1:1 quoting needs an onboarded LI.FI integrator (Partner Portal +
   agreement), a separate business step.

### 4. Generate the agent wallet + check balances

```bash
npm install && npm run build
node dist/src/cli.js keygen        # save the private key in secure storage
TAKER_PRIVATE_KEY=0x... node dist/src/cli.js balance
```

### 5. ERC-8004 registration (mainnet, needs CELO for gas)

```bash
TAKER_PRIVATE_KEY=0x... node dist/src/cli.js register
# -> prints agentId. Update agent-registration.json with it, commit + push, then:
TAKER_PRIVATE_KEY=0x... node dist/src/cli.js finalize --agent-id <n>
```

### 6. Mainnet demo payout (the scored onchain activity)

```bash
TAKER_PRIVATE_KEY=0x... node dist/src/cli.js payout \
  --recipient 0xE24342D77E6Dd02bfa14C153C5B529Bc46564ffC \
  --amount 1 --currency cNGN --execute
# -> receipt in receipts/payout-<rfqId>.json (rfqId, swap tx, payout tx, rate)
```

Then verify the tag landed:

```bash
node dist/src/cli.js verify-tag --hash <swap-tx-hash>
# expect: { codes: ["celo_53aba9f0b0c0"], schemaId: 0 }
```

### 7. Submit on Loops (before 2026-12-07 09:00 GMT)

Submit the repo URL + a short write-up: what the agent does, the named user
and job, and the transaction hashes (swap + payout) from the receipt. Mention
the funding source of every amount (faucet vs operator funds) — the judges
ask where users and volume came from.

## Track requirements — how each is met

| Requirement | How |
|---|---|
| ≥1 tagged Textile FX conversion on Celo mainnet, in the product flow | Step 6 swap, tag appended to `transactions.swap.data` |
| Payments in a local stablecoin reach a recipient outside the team | Step 6 payout transfer to the user's wallet (she is the client, not the team) |
| ERC-8004 identity | Step 5 (`register()` + `setAgentURI`) |
| No arbitrage / self-trading / maker activity | The agent only converts client funds to pay a worker; it never makes markets |

## What was NOT done (honest gaps)

- No mainnet transaction has been sent yet — everything onchain (register,
  swap, payout) awaits steps 2–6 above. The code paths are unit-tested and
  the quote path is verified live; the broadcast paths are untested on mainnet.
- Self Agent ID is **not** used: it needs passport proof of a real person and
  the user has no passport yet. It is recommended, not required, for this track.
- No LI.FI integration was built: 1:1 quoting needs an onboarded integrator
  (Partner Portal + agreement), which is a business step outside this build.
