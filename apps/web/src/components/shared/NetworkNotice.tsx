import { useConnection } from "wagmi";
import { isAllowedChain, isOracleUrlSafe } from "@/constants";

const NetworkNotice = () => {
  const { isConnected, chain } = useConnection();
  const oracleSafe = isOracleUrlSafe();
  const badChain = isConnected && !isAllowedChain(chain?.id);

  return (
    <div className="w-full border-b border-border bg-background">
      <div className="max-w-5xl mx-auto px-8 py-2.5 space-y-1.5 text-xs">
        <p className="text-foreground">
          <span className="font-semibold">Research PoC (Sepolia testnet or local Anvil only).</span>{" "}
          This app creates a temporary burner key in your browser. Do not use a real wallet private key.
        </p>
        {!oracleSafe && (
          <p className="text-destructive font-medium" role="alert">
            Unsafe oracle URL: set VITE_ORACLE_URL to HTTPS for public use. Signing is disabled.
          </p>
        )}
        {badChain && (
          <p className="text-destructive font-medium" role="alert">
            Unsupported network ({chain?.name || chain?.id}). Switch your wallet to Sepolia or local Anvil. Mainnet is blocked.
          </p>
        )}
      </div>
    </div>
  );
};

export default NetworkNotice;
