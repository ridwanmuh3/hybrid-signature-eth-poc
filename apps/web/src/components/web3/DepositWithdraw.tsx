import { useEffect, useState } from "react";
import {
  useConnection,
  useSendTransaction,
  useWaitForTransactionReceipt,
} from "wagmi";
import {
  createPublicClient,
  createWalletClient,
  http,
  parseEther,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import {
  CONTRACT_ABI,
  HAS_CONTRACT_ADDRESS,
  RESOLVED_CONTRACT_ADDRESS,
  isAllowedChain,
} from "@/constants";
import { useBurnerStore } from "@/stores/burner";

const parsePositiveEth = (raw: string): bigint | null => {
  if (!raw || !/^\d+(\.\d{1,18})?$/.test(raw)) return null;
  const wei = parseEther(raw);
  return wei > 0n ? wei : null;
};

const DepositWithdraw = () => {
  const { isConnected, chain } = useConnection();
  const { burner } = useBurnerStore();

  const [fundAmount, setFundAmount] = useState("");
  const [depositAmount, setDepositAmount] = useState("");
  const [withdrawAmount, setWithdrawAmount] = useState("");
  const [fundError, setFundError] = useState("");
  const [depositError, setDepositError] = useState("");
  const [withdrawError, setWithdrawError] = useState("");
  const [actionMessage, setActionMessage] = useState("");
  const [isDepositing, setIsDepositing] = useState(false);
  const [isWithdrawing, setIsWithdrawing] = useState(false);

  const chainAllowed = isAllowedChain(chain?.id);
  const canUseContract = HAS_CONTRACT_ADDRESS && chainAllowed && Boolean(burner);

  const {
    sendTransactionAsync,
    isPending: isFunding,
    data: fundTxHash,
  } = useSendTransaction();
  const fundReceipt = useWaitForTransactionReceipt({ hash: fundTxHash });

  useEffect(() => {
    if (fundReceipt.data?.transactionHash) {
      window.dispatchEvent(new CustomEvent("balance-updated"));
    }
  }, [fundReceipt.data?.transactionHash]);

  const statusMessage =
    actionMessage ||
    (fundReceipt.data?.transactionHash ? "Test ETH sent to burner wallet." : "");

  const getBurnerClients = () => {
    if (!burner || !chain) {
      throw new Error("Create a burner key and connect to Sepolia or local Anvil first.");
    }
    const rpcUrl = chain.rpcUrls.default.http[0];
    const account = privateKeyToAccount(burner.privateKey);
    const transport = http(rpcUrl);
    return {
      walletClient: createWalletClient({ account, chain, transport }),
      publicClient: createPublicClient({ chain, transport }),
    };
  };

  const handleFundBurner = async () => {
    setFundError("");
    setActionMessage("");
    const value = parsePositiveEth(fundAmount);
    if (!value) {
      setFundError("Enter a valid ETH amount greater than 0.");
      return;
    }
    if (!burner) {
      setFundError("Create a burner key first.");
      return;
    }
    if (!chainAllowed) {
      setFundError("Switch your wallet to Sepolia or local Anvil first.");
      return;
    }
    try {
      await sendTransactionAsync({
        to: burner.address,
        value,
      });
      setFundAmount("");
    } catch (err: unknown) {
      setFundError("Transfer failed: " + (err as Error).message);
    }
  };

  const handleDeposit = async () => {
    setDepositError("");
    setActionMessage("");
    const value = parsePositiveEth(depositAmount);
    if (!value) {
      setDepositError("Enter a valid ETH amount greater than 0.");
      return;
    }
    setIsDepositing(true);
    try {
      const { walletClient, publicClient } = getBurnerClients();
      const hash = await walletClient.writeContract({
        address: RESOLVED_CONTRACT_ADDRESS,
        abi: CONTRACT_ABI,
        functionName: "deposit",
        value,
      });
      await publicClient.waitForTransactionReceipt({ hash });
      setDepositAmount("");
      setActionMessage("Burner ETH deposited into the contract ledger.");
      window.dispatchEvent(new CustomEvent("balance-updated"));
    } catch (err: unknown) {
      setDepositError(
        "Deposit failed. Ensure the burner wallet has enough ETH for the deposit and gas. Details: " +
          (err as Error).message,
      );
    } finally {
      setIsDepositing(false);
    }
  };

  const handleWithdraw = async () => {
    setWithdrawError("");
    setActionMessage("");
    const value = parsePositiveEth(withdrawAmount);
    if (!value) {
      setWithdrawError("Enter a valid ETH amount greater than 0.");
      return;
    }
    setIsWithdrawing(true);
    try {
      const { walletClient, publicClient } = getBurnerClients();
      const hash = await walletClient.writeContract({
        address: RESOLVED_CONTRACT_ADDRESS,
        abi: CONTRACT_ABI,
        functionName: "withdraw",
        args: [value],
      });
      await publicClient.waitForTransactionReceipt({ hash });
      setWithdrawAmount("");
      setActionMessage("ETH withdrawn from the ledger back to the burner wallet.");
      window.dispatchEvent(new CustomEvent("balance-updated"));
    } catch (err: unknown) {
      setWithdrawError(
        "Withdraw failed. Check your burner ledger balance and gas. Details: " +
          (err as Error).message,
      );
    } finally {
      setIsWithdrawing(false);
    }
  };

  if (!burner) return null;

  return (
    <div className="border-t border-border pt-4 space-y-3">
      {statusMessage && (
        <p className="text-foreground text-xs font-medium" role="status">
          {statusMessage}
        </p>
      )}

      <div className="space-y-1">
        <label
          htmlFor="fund-burner-amount"
          className="text-xs font-medium text-foreground"
        >
          1. Send test ETH to burner (keeps a little for gas)
        </label>
        <div className="flex gap-2 flex-col sm:flex-row sm:items-start">
          <div className="flex-1 flex flex-col gap-1">
            <Input
              id="fund-burner-amount"
              type="number"
              step="0.0001"
              min="0"
              placeholder="0.005"
              value={fundAmount}
              onChange={(e) => setFundAmount(e.target.value)}
              className="text-xs"
              aria-invalid={!!fundError}
              aria-describedby={fundError ? "fund-error" : undefined}
            />
            {fundError && (
              <p id="fund-error" className="text-destructive text-xs" role="alert">
                {fundError}
              </p>
            )}
          </div>
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={handleFundBurner}
            disabled={isFunding || !isConnected || !chainAllowed}
            className="cursor-pointer shrink-0"
          >
            {isFunding ? <Spinner /> : "Fund Burner"}
          </Button>
        </div>
      </div>

      <div className="space-y-1">
        <label
          htmlFor="deposit-ledger-amount"
          className="text-xs font-medium text-foreground"
        >
          2. Deposit from burner into contract ledger
        </label>
        <div className="flex gap-2 flex-col sm:flex-row sm:items-start">
          <div className="flex-1 flex flex-col gap-1">
            <Input
              id="deposit-ledger-amount"
              type="number"
              step="0.0001"
              min="0"
              placeholder="0.002"
              value={depositAmount}
              onChange={(e) => setDepositAmount(e.target.value)}
              className="text-xs"
              aria-invalid={!!depositError}
              aria-describedby={depositError ? "deposit-error" : undefined}
            />
            {depositError && (
              <p id="deposit-error" className="text-destructive text-xs" role="alert">
                {depositError}
              </p>
            )}
          </div>
          <Button
            type="button"
            size="sm"
            onClick={handleDeposit}
            disabled={isDepositing || !canUseContract || !isConnected}
            className="cursor-pointer shrink-0"
          >
            {isDepositing ? <Spinner /> : "Deposit"}
          </Button>
        </div>
      </div>

      <div className="space-y-1">
        <label
          htmlFor="withdraw-ledger-amount"
          className="text-xs font-medium text-foreground"
        >
          3. Withdraw from ledger back to burner
        </label>
        <div className="flex gap-2 flex-col sm:flex-row sm:items-start">
          <div className="flex-1 flex flex-col gap-1">
            <Input
              id="withdraw-ledger-amount"
              type="number"
              step="0.0001"
              min="0"
              placeholder="0.001"
              value={withdrawAmount}
              onChange={(e) => setWithdrawAmount(e.target.value)}
              className="text-xs"
              aria-invalid={!!withdrawError}
              aria-describedby={withdrawError ? "withdraw-error" : undefined}
            />
            {withdrawError && (
              <p id="withdraw-error" className="text-destructive text-xs" role="alert">
                {withdrawError}
              </p>
            )}
          </div>
          <Button
            type="button"
            size="sm"
            variant="destructive"
            onClick={handleWithdraw}
            disabled={isWithdrawing || !canUseContract || !isConnected}
            className="cursor-pointer shrink-0"
          >
            {isWithdrawing ? <Spinner /> : "Withdraw"}
          </Button>
        </div>
      </div>
    </div>
  );
};

export default DepositWithdraw;
