// ERC-8021 attribution tags for Celo (github.com/celo-org/attribution-tags).
// Tagging is open to everyone; which codes get credited is resolved at the
// registry/indexer layer. Our code is derived from the repo slug with
// codeFromRepo(); if Loops assigns a code at registration, pass BOTH codes
// (ATTRIBUTION_CODE env, comma-separated) so the assigned one is credited.
import { toDataSuffix, codeFromRepo, verifyTx } from '@celo/attribution-tags';
import { concat, type Hex } from 'viem';
import {
  DEFAULT_ATTRIBUTION_CODE,
  REPO_SLUG,
  attributionCodes,
  type AgentPublicClient,
} from './config.js';

/** Assert the SDK derives exactly the code we recorded in config. */
export function derivedCode(): string {
  return codeFromRepo(REPO_SLUG);
}

export function assertCodeMatches(): void {
  const derived = derivedCode();
  if (derived !== DEFAULT_ATTRIBUTION_CODE) {
    throw new Error(
      `attribution code mismatch: codeFromRepo(${REPO_SLUG}) = ${derived}, ` +
        `config says ${DEFAULT_ATTRIBUTION_CODE}. Fix config or repo slug.`,
    );
  }
}

/** The ERC-8021 suffix bytes carrying our code(s). */
export function attributionSuffix(): Hex {
  return toDataSuffix(attributionCodes()) as Hex;
}

/** Append the attribution suffix to transaction calldata. */
export function withTag(data: Hex): Hex {
  return concat([data, attributionSuffix()]);
}

/** Decode the attribution codes on a mined transaction (null if untagged). */
export async function verifyTag(
  client: AgentPublicClient,
  hash: Hex,
): Promise<{ codes: string[]; schemaId: number } | null> {
  type ExpectedClient = Parameters<typeof verifyTx>[0]['client'];
  return verifyTx({ client: client as unknown as ExpectedClient, hash });
}
