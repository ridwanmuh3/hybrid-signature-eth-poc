import { useEffect } from "react";
import { useBalance, useBytecode, useConnection } from "wagmi";
import { CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Wallet } from "lucide-react";
import { formatEther } from "viem";
import { useKeypairStore } from "@/stores/keypair";
import { useBurnerStore } from "@/stores/burner";
import CopyClipboardButton from "@/components/shared/CopyClipboardButton";
import {
  HAS_CONTRACT_ADDRESS,
  RESOLVED_CONTRACT_ADDRESS,
  isAllowedChain,
} from "@/constants";
import { useContractLedgerBalance } from "@/features/web3/useContractLedgerBalance";
import { useContractEthBalance } from "@/features/web3/useContractEthBalance";

const WalletDetails = () => {
  const { address, isConnected, chain } = useConnection();
  const { keypair, resetKeypair } = useKeypairStore();
  const { burner, createBurner, clearBurner } = useBurnerStore();

  const { balance: burnerLedgerBalance, refetch: refetchBurnerLedger } =
    useContractLedgerBalance(burner?.address);
  const { data: burnerEthData, refetch: refetchBurnerEth } = useBalance({
    address: burner?.address,
    chainId: chain?.id,
    query: { enabled: Boolean(burner?.address) && isAllowedChain(chain?.id) },
  });
  const { balance: contractEthBalance, refetch: refetchContractEth } =
    useContractEthBalance();
  const contractBytecode = useBytecode({
    address: RESOLVED_CONTRACT_ADDRESS,
    query: { enabled: HAS_CONTRACT_ADDRESS },
  });

  useEffect(() => {
    const onBalanceUpdated = () => {
      void refetchBurnerLedger();
      void refetchBurnerEth();
      void refetchContractEth();
    };
    window.addEventListener("balance-updated", onBalanceUpdated);
    return () => window.removeEventListener("balance-updated", onBalanceUpdated);
  }, [refetchBurnerLedger, refetchBurnerEth, refetchContractEth]);

  const roundedBurnerLedger = Number(formatEther(burnerLedgerBalance)).toFixed(4);
  const roundedBurnerEth = Number(
    formatEther(burnerEthData?.value ?? 0n),
  ).toFixed(4);
  const roundedContractEthBalance = Number(
    formatEther(contractEthBalance),
  ).toFixed(4);
  const hasContractCode = Boolean(
    contractBytecode.data && contractBytecode.data !== "0x",
  );
  const canUseContract = HAS_CONTRACT_ADDRESS && hasContractCode;
  const contractStatus = !HAS_CONTRACT_ADDRESS
    ? "Not configured"
    : contractBytecode.isLoading
      ? "Checking deployment"
      : hasContractCode
        ? "Ready"
        : "No deployed contract on this network";

  const handleNewBurner = () => {
    createBurner();
    resetKeypair();
  };

  const handleClearBurner = () => {
    clearBurner();
    resetKeypair();
  };

  return (
    <>
      <CardHeader>
        <div className="flex gap-3 items-center">
          <div className="p-2.5 border border-input text-foreground bg-muted rounded-md">
            <Wallet className="size-5 text-muted-foreground" aria-hidden="true" />
          </div>
          <CardTitle className="text-base">Wallet &amp; Burner Info</CardTitle>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-3">
          <div className="flex gap-1 justify-between flex-col">
            <p className="text-foreground font-semibold text-sm">
              Contract Address
            </p>
            <p className="text-muted-foreground text-sm break-all">
              {HAS_CONTRACT_ADDRESS
                ? RESOLVED_CONTRACT_ADDRESS
                : "Not configured"}
            </p>
          </div>
          <div className="flex gap-1 justify-between flex-col">
            <p className="text-foreground font-semibold text-sm">
              Contract Status
            </p>
            <p className="text-muted-foreground text-sm break-all">
              {contractStatus}
            </p>
          </div>
          <div className="flex gap-1 justify-between flex-col">
            <p className="text-foreground font-semibold text-sm">
              Total Contract ETH
            </p>
            <p className="text-muted-foreground text-sm break-all">
              {canUseContract
                ? `${roundedContractEthBalance} ETH`
                : "Not available"}
            </p>
          </div>
        </div>

        <div className="space-y-3 border-t border-border pt-4">
          <div className="flex items-center justify-between gap-2">
            <p className="text-foreground font-semibold text-sm">
              Temporary Burner Account
            </p>
            {burner && (
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleNewBurner}
                  className="h-8 text-xs cursor-pointer"
                >
                  New Key
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={handleClearBurner}
                  className="h-8 text-xs text-destructive hover:text-destructive cursor-pointer"
                >
                  Clear
                </Button>
              </div>
            )}
          </div>
          {burner ? (
            <div className="space-y-2.5">
              <div className="relative">
                <p className="text-muted-foreground text-xs break-all py-2 px-3 pr-11 border border-input rounded-md bg-muted/40">
                  {burner.address}
                </p>
                <CopyClipboardButton
                  className="absolute top-0.5 right-0.5"
                  content={burner.address}
                />
              </div>
              <div className="grid grid-cols-2 gap-3 text-sm">
                <div>
                  <p className="text-xs text-muted-foreground">Burner Wallet ETH</p>
                  <p className="font-medium text-foreground">
                    {roundedBurnerEth} ETH
                  </p>
                </div>
                <div>
                  <p className="text-xs text-muted-foreground">Burner Ledger ETH</p>
                  <p className="font-medium text-foreground">
                    {roundedBurnerLedger} ETH
                  </p>
                </div>
              </div>
              <p className="text-xs text-muted-foreground">
                This key lives only in browser memory. Closing the tab deletes it.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              <p className="text-xs text-muted-foreground">
                This PoC blocks your personal wallet private key. Create a temporary burner key to sign and send test transactions.
              </p>
              <Button
                type="button"
                size="sm"
                onClick={handleNewBurner}
                className="w-full cursor-pointer"
              >
                Create Burner Key
              </Button>
            </div>
          )}
        </div>

        <div className="space-y-3 border-t border-border pt-4">
          {isConnected ? (
            <>
              <div className="flex gap-1 justify-between flex-col">
                <p className="text-foreground font-semibold text-sm">
                  Connected Wallet (for funding only)
                </p>
                <p className="text-muted-foreground text-sm break-all">
                  {address}
                </p>
              </div>
              <div className="flex gap-1 justify-between flex-col">
                <p className="text-foreground font-semibold text-sm">Network</p>
                <p className="text-muted-foreground text-sm break-all">
                  {chain?.name}
                </p>
              </div>
              {keypair.algorithm && (
                <div className="flex gap-1 justify-between flex-col">
                  <p className="text-foreground font-semibold text-sm">
                    Active Algorithm
                  </p>
                  <p className="text-muted-foreground text-sm break-all">
                    {keypair.algorithm === "ECDSA"
                      ? "Secp256k1"
                      : keypair.algorithm}
                  </p>
                </div>
              )}
            </>
          ) : (
            <p className="text-muted-foreground text-xs text-center">
              Connect a testnet wallet only if you want to fund the burner account with Sepolia or Anvil ETH.
            </p>
          )}
        </div>
      </CardContent>
    </>
  );
};

export default WalletDetails;
