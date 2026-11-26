# LocalPay Agent

Pay workers in their local stablecoin on **Celo mainnet**: a client pays USDT,
the agent converts on **Textile FX** and pays the worker out in cNGN / IDRX /
wBRL — every transaction carrying our ERC-8021 attribution tag, and the agent
itself registered on **ERC-8004**.

Built for the **Agents Open for Business** hackathon
([loops.house](https://www.loops.house/agents-open-for-business)),
**Stablecoin Corridors** track (1st $1,000 / 2nd $600 / 3rd $400).
Submission closes **2026-12-07 09:00 GMT**; winners announced 2026-12-11.

## How it works

```
client pays USDT ──► agent wallet ──► Textile FX RFQ (USDT -> cNGN)
                                              │  (firm quote, 60s window)
                                              ▼
                                    swap on LimitOrderReactor
                                              │  (attribution-tagged)
                                              ▼
                                    cNGN paid to the worker
                                              │  (attribution-tagged transfer)
                                              ▼
                                    receipt JSON (rfqId, tx hashes, rate)
```

1. **Quote** — keyless Textile RFQ v2: `preview` (free estimate) then a firm
   quote. No API key needed; the first firm request signs an EIP-712
   `TakerControl` proof (the wallet proves it controls the taker address).
2. **Approve** — `takerPays` of USDT to the Textile reactor (with the
   USDT-style approve-reset when an allowance already exists).
3. **Swap** — broadcasts `transactions.swap` with our attribution suffix
   appended to the calldata, waits for the receipt, reports the hash to
   Textile, confirms `filled`.
4. **Pay out** — transfers the received local stablecoin to the worker, also
   attribution-tagged, and writes a receipt JSON.

The agent never holds the client's card or password — it only moves
stablecoins the client funded it with.

## Quickstart

```bash
npm install
npm run build
npm test            # 10 unit tests, no network

# 1. Fresh agent wallet (save the private key in secure storage, never commit it)
node dist/src/cli.js keygen

# 2. Fund it: hackathon faucets (see SUBMISSION.md) + ~$1 USDT for the swap
TAKER_PRIVATE_KEY=0x... node dist/src/cli.js balance

# 3. Free preview — live rate, no wallet, no spend
node dist/src/cli.js preview --sell USDT --buy cNGN --amount 1

# 4. Dry-run a payout (quotes only, nothing broadcast)
node dist/src/cli.js payout --recipient 0x... --amount 1 --currency cNGN

# 5. Execute it (broadcasts approve + swap + payout)
TAKER_PRIVATE_KEY=0x... node dist/src/cli.js payout --recipient 0x... \
  --amount 1 --currency cNGN --execute

# 6. ERC-8004 identity (required for every track)
TAKER_PRIVATE_KEY=0x... node dist/src/cli.js register
# ... update agent-registration.json with the agentId, push it, then:
TAKER_PRIVATE_KEY=0x... node dist/src/cli.js finalize --agent-id <n>

# 7. Verify a transaction carries our tag
node dist/src/cli.js verify-tag --hash 0x...
```

Env vars: `TAKER_PRIVATE_KEY` (required for payout/register),
`CELO_RPC_URL` (optional, default `https://forno.celo.org`),
`ATTRIBUTION_CODE` (optional; if Loops assigns a code at registration, set it
to a comma-separated list with both codes).

## Costs & risks (as of 2026-11-26, verified live)

| Item | Figure | Source |
|---|---|---|
| Textile taker fee | 2 bps of the sell amount (e.g. $0.0002 on $1) | RFQ preview, live 2026-11-26 |
| Minimum swap, mainnet | $1 notional | Textile RFQ docs |
| Live preview, 2026-11-26 | 1 USDT → 1,439.57 cNGN (rateRay 694514000358768429710806) | `preview` run, this repo |
| Celo gas per tx | order 0.001–0.01 CELO (estimate, not measured) | — |
| Hackathon CELO faucet | 0.25 CELO per claim, code `PM2M4C`, until Dec 7 | Loops FAQ |
| Hackathon USDT faucet | 0.10 USDT per claim, code `QXO4ND`, until Dec 7 | Loops FAQ |

**Funding gap — read this first:** the mainnet swap needs at least **$1 of
USDT**, but the USDT faucet only gives **0.10 per claim**. The demo swap
therefore needs ~$1–2 of real USDT funded by the operator (the value is not
lost — it is swapped to cNGN and paid out; only the 2 bps fee + gas are
spent). See `SUBMISSION.md` for the options.

**Risks, named plainly:**

- **No maker, no quote.** A firm quote is not guaranteed; `no_quote` is a
  normal outcome when makers are offline or the size is too small. The agent
  retries a fresh quote rather than forcing a trade.
- **Quote expiry (60 s).** The firm quote dies fast; approval must confirm
  before `expiresAt` or the agent requests a new quote.
- **cNGN peg.** cNGN is a third-party naira stablecoin (see cngn.co); its peg
  depends on its issuer's reserves, not on this agent. The demo moves $1.
- **Contract risk.** The swap settles through Textile's LimitOrderReactor
  (`0xa9AA…35b3`) and ERC-20 transfers — audited-code risk is out of scope
  for a $1 demo, but it is real at larger sizes.
- **Faucets are first-come, first-served** and close Dec 7; claim early.
- **This analysis is read-only research, not financial advice.** The agent
  code only moves funds when the operator explicitly runs it with
  `--execute`; nothing here signs or submits a transaction by itself.

## Funding the agent wallet (options)

1. **Hackathon faucets** (free, browser form): CELO 0.25 + USDT 0.10 per
   claim — covers gas, not the $1 swap minimum.
2. **Operator funds ~$1–2 USDT** on Celo mainnet (see `SUBMISSION.md`).
3. **LI.FI Intents (optional cross-chain rail):** if the USDT sits on another
   chain, LI.FI Intents can move it to Celo; a 1:1 quote needs an onboarded
   integrator (Partner Portal at portal.li.fi + an integration agreement with
   LI.FI) — a separate business onboarding step, not part of this build, and
   not required for the track (the track requires the Textile FX conversion,
   which this agent does).

## Attribution tag

Code `celo_53aba9f0b0c0`, derived from this repo slug with
`codeFromRepo('zonglinc00-debug/celo-localpay-agent')` (SHA-256, first 12 hex
chars). The CLI asserts the derivation at startup. If Loops assigns a
different code at registration, set `ATTRIBUTION_CODE` to both codes
(comma-separated) so the assigned one is credited.

## Layout

```
src/
  config.ts       chain, tokens, reactor, registry, attribution code
  attribution.ts  ERC-8021 suffix helpers (@celo/attribution-tags)
  textile.ts      Textile RFQ v2 client (preview/quote/approve/swap/report)
  payout.ts       the payout job (validate -> quote -> swap -> pay -> receipt)
  register8004.ts ERC-8004 registration (EIP-8004, verified against the EIP)
  cli.ts          keygen | preview | payout | balance | register | finalize | verify-tag
test/unit.test.ts  10 unit tests (no network)
agent-registration.json  ERC-8004 registration file (registrations filled in after minting)
SUBMISSION.md     registration + mainnet demo + submission checklist
```

## Status (2026-11-26)

- [x] Code complete, `tsc` clean, 10/10 unit tests pass
- [x] Live Textile preview verified (1 USDT → 1,439.57 cNGN, 2 bps fee)
- [x] Payout dry-run verified (quotes only, nothing broadcast)
- [ ] Faucet claims (browser form — operator step)
- [ ] ERC-8004 `register()` on mainnet (needs funded agent wallet)
- [ ] Mainnet demo payout $1 USDT → cNGN → recipient (needs ~$1–2 real USDT)
- [ ] Loops registration + submission (browser steps — operator step)
