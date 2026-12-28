import type { Keypair } from "@/types/keypair";
import { create } from "zustand";

export type KeypairState = {
  keypair: Keypair;
  setKeypair: (keys: Keypair) => void;
  resetKeypair: () => void;
};

const emptyKeypair: Keypair = {
  status: "",
  algorithm: "",
  mode: "",
  private_key: "0x",
  public_key: "0x",
};

export const useKeypairStore = create<KeypairState>()((set) => ({
  keypair: emptyKeypair,
  setKeypair: (keypair) => set(() => ({ keypair })),
  resetKeypair: () => set(() => ({ keypair: emptyKeypair })),
}));
