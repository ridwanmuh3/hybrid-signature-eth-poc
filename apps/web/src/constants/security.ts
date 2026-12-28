import { privateKeyToAccount } from "viem/accounts";
import type { Hex } from "viem";

export const ALLOWED_CHAIN_IDS = [31337, 11155111] as const;

export function isAllowedChain(chainId?: number): boolean {
  if (!chainId) return false;
  return (ALLOWED_CHAIN_IDS as readonly number[]).includes(chainId);
}

export function isLocalHostname(hostname: string): boolean {
  return (
    hostname === "localhost" ||
    hostname === "127.0.0.1" ||
    hostname === "0.0.0.0" ||
    hostname === "::1"
  );
}

export function getOracleUrl(): string {
  return import.meta.env.VITE_ORACLE_URL || "http://localhost:9000";
}

export function isOracleUrlSafe(): boolean {
  try {
    const parsed = new URL(getOracleUrl());
    return parsed.protocol === "https:" || isLocalHostname(parsed.hostname);
  } catch {
    return false;
  }
}

export function tryDeriveAddress(privateKey: string): string | null {
  if (!/^0x[a-fA-F0-9]{64}$/.test(privateKey)) {
    return null;
  }
  try {
    return privateKeyToAccount(privateKey as Hex).address;
  } catch {
    return null;
  }
}

export function isSameAddress(a?: string | null, b?: string | null): boolean {
  if (!a || !b) return false;
  return a.toLowerCase() === b.toLowerCase();
}

export function isOwnWalletKey(
  privateKey: string,
  connectedAddress?: string,
): boolean {
  const derived = tryDeriveAddress(privateKey);
  return Boolean(derived && isSameAddress(derived, connectedAddress));
}
