import { useForm } from "react-hook-form";
import { useState } from "react";
import { useConnection } from "wagmi";
import {
  Form,
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@/components/ui/form";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { z } from "zod";
import { zodResolver } from "@hookform/resolvers/zod";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  isAllowedChain,
  isOracleUrlSafe,
  isSameAddress,
  pqcAlgorithms,
} from "@/constants";
import { useGenerateKeypair } from "@/features/keypair/useGenerateKeypair";
import { type KeypairState } from "@/stores/keypair";
import { useBurnerStore } from "@/stores/burner";
import { Spinner } from "@/components/ui/spinner";
import { generateKeypairFormSchema } from "@/schemas/keypairFormSchema";

const GenerateKeypairForm = (keypair: Pick<KeypairState, "keypair" | "setKeypair">) => {
  const { address: connectedAddress, isConnected, chain } = useConnection();
  const { burner, createBurner } = useBurnerStore();

  const form = useForm<z.infer<typeof generateKeypairFormSchema>>({
    resolver: zodResolver(generateKeypairFormSchema),
    defaultValues: {
      algorithm: "ML-DSA-65",
      mode: "hybrid",
    },
  });

  const generateKeypair = useGenerateKeypair();
  const selectedAlgorithm = form.watch("algorithm");
  const selectedMode = form.watch("mode");

  const [formError, setFormError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  const oracleSafe = isOracleUrlSafe();
  const chainBlocked = isConnected && !isAllowedChain(chain?.id);
  const burnerMatchesWallet = Boolean(
    burner && isSameAddress(burner.address, connectedAddress),
  );

  const onSubmit = async (
    values: z.infer<typeof generateKeypairFormSchema>,
  ) => {
    setFormError("");
    setSuccessMessage("");

    if (!oracleSafe) {
      setFormError("Signing is disabled because VITE_ORACLE_URL is not HTTPS.");
      return;
    }
    if (chainBlocked) {
      setFormError(
        "Switch your wallet to Sepolia or local Anvil. Mainnet is blocked for this PoC.",
      );
      return;
    }

    const activeBurner = burner ?? createBurner();

    if (isSameAddress(activeBurner.address, connectedAddress)) {
      setFormError(
        "Rejected: your personal wallet cannot be used as the signing key. Create a new burner key.",
      );
      return;
    }

    if (values.mode === "single" && values.algorithm === "ECDSA") {
      keypair.setKeypair({
        status: "success",
        mode: "single",
        algorithm: "ECDSA",
        private_key: activeBurner.privateKey,
        public_key: activeBurner.publicKey,
      });
      setSuccessMessage("Temporary ECDSA keypair ready.");
      return;
    }

    try {
      const payload = {
        algorithm: values.algorithm,
        mode: values.mode,
        ecdsa_private_key:
          values.mode === "hybrid" ? activeBurner.privateKey : undefined,
      };

      const { data } = await generateKeypair.mutateAsync(payload);

      keypair.setKeypair({ ...data });
      setSuccessMessage("Keypair generated. You can now send a test transaction.");
    } catch (err) {
      console.error("Failed to generate keypair:", err);
      setFormError("Keypair generation failed. Check the oracle connection and try again.");
    }
  };

  return (
    <Card className="max-h-fit bg-background border-input shadow-sm animate-in fade-in slide-in-from-top-4 duration-500">
      <CardHeader>
        <CardTitle className="text-base">Generate Keypair</CardTitle>
        <CardDescription className="text-sm text-muted-foreground">
          Create a temporary keypair for testing. Personal wallet private keys are not accepted.
        </CardDescription>
      </CardHeader>
      <CardContent>
        {(formError || successMessage) && (
          <div className="mb-4">
            {formError && (
              <p className="text-destructive text-sm" role="alert">
                {formError}
              </p>
            )}
            {successMessage && (
              <p className="text-foreground text-sm font-medium" role="status">
                {successMessage}
              </p>
            )}
          </div>
        )}
        <Form {...form}>
          <form onSubmit={form.handleSubmit(onSubmit)} className="space-y-6">
            <FormField
              control={form.control}
              name="algorithm"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="font-semibold text-sm">
                    Signature Algorithm
                  </FormLabel>
                  <Select
                    onValueChange={(value) => {
                      field.onChange(value);
                      if (value === "ECDSA") {
                        form.setValue("mode", "single");
                      }
                    }}
                    defaultValue={field.value}
                  >
                    <FormControl>
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="Choose Algorithm" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="ECDSA" className="font-semibold">
                        Secp256k1 (Standard Ethereum)
                      </SelectItem>
                      {pqcAlgorithms.map((alg) => (
                        <SelectItem key={alg} value={alg}>
                          {alg} (Post-Quantum)
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FormMessage />
                </FormItem>
              )}
            />
            <FormField
              control={form.control}
              name="mode"
              render={({ field }) => (
                <FormItem>
                  <FormLabel className="font-semibold text-sm">
                    Operation Mode
                  </FormLabel>
                  <Select
                    onValueChange={field.onChange}
                    value={field.value}
                    defaultValue={field.value}
                  >
                    <FormControl>
                      <SelectTrigger className="w-full">
                        <SelectValue placeholder="Choose Mode" />
                      </SelectTrigger>
                    </FormControl>
                    <SelectContent>
                      <SelectItem value="single">
                        Single Scheme
                        {selectedAlgorithm === "ECDSA"
                          ? " (Standard)"
                          : " (Pure Post-Quantum)"}
                      </SelectItem>
                      <SelectItem
                        disabled={selectedAlgorithm === "ECDSA"}
                        value="hybrid"
                      >
                        Hybrid Scheme (Secp256k1 + PQC)
                      </SelectItem>
                    </SelectContent>
                  </Select>
                </FormItem>
              )}
            />

            <div className="p-3 border border-input rounded-md bg-muted/40 space-y-1">
              <p className="text-xs font-semibold text-foreground">
                Signing identity
              </p>
              <p className="text-xs text-muted-foreground">
                {selectedMode === "hybrid" || selectedAlgorithm === "ECDSA"
                  ? burner
                    ? `Uses temporary burner account ${burner.address}.`
                    : "A temporary burner account will be created automatically in this browser."
                  : "Uses a fresh post-quantum key generated for this test session."}
              </p>
              {burnerMatchesWallet && (
                <p className="text-xs text-destructive font-medium" role="alert">
                  Burner address matches your connected wallet. Click New Key in Wallet &amp; Burner Info.
                </p>
              )}
            </div>

            <div className="flex justify-end">
              <Button
                className="w-full cursor-pointer"
                type="submit"
                disabled={
                  generateKeypair.isPending ||
                  !oracleSafe ||
                  chainBlocked ||
                  burnerMatchesWallet
                }
              >
                {generateKeypair.isPending ? (
                  <Spinner />
                ) : (
                  "Generate Temporary Keypair"
                )}
              </Button>
            </div>
          </form>
        </Form>
      </CardContent>
    </Card>
  );
};

export default GenerateKeypairForm;
