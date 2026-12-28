import type { Address, Hex } from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { create } from "zustand";

export type BurnerAccount = {
  privateKey: Hex;
  publicKey: Hex;
  address: Address;
};

export type BurnerState = {
  burner: BurnerAccount | null;
  createBurner: () => BurnerAccount;
  clearBurner: () => void;
};

export const useBurnerStore = create<BurnerState>()((set) => ({
  burner: null,
  createBurner: () => {
    const privateKey = generatePrivateKey();
    const account = privateKeyToAccount(privateKey);
    const next: BurnerAccount = {
      privateKey,
      publicKey: account.publicKey,
      address: account.address,
    };
    set({ burner: next });
    return next;
  },
  clearBurner: () => set({ burner: null }),
}));
