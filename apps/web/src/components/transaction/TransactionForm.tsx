import { useForm } from "react-hook-form";
import { useEffect, useState } from "react";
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
import { Input } from "@/components/ui/input";
import { Button } from "../ui/button";
import { useConnection } from "wagmi";
import { useSendAndSignTransaction } from "@/features/transaction/useSendAndSignTransaction";
import { useTxResultStore } from "@/stores/transaction";
import { useKeypairStore } from "@/stores/keypair";
import { useBurnerStore } from "@/stores/burner";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../ui/select";
import {
  isAllowedChain,
  isOracleUrlSafe,
  isOwnWalletKey,
  isSameAddress,
  pqcAlgorithms,
} from "@/constants";
import { parseEther } from "viem";
import { Spinner } from "../ui/spinner";
import { sendAndSignTxFormSchema } from "@/schemas/sendAndSignTxFormSchema";

const TransactionForm = () => {
  const { keypair } = useKeypairStore();
  const { burner } = useBurnerStore();

  const initialAlgorithm = keypair.algorithm
    ? (keypair.algorithm.replace("Hybrid-Secp256k1-", "") as z.infer<
        typeof sendAndSignTxFormSchema
      >["algorithm"])
    : "ML-DSA-65";
  const initialMode =
    keypair.mode === "single" || keypair.mode === "hybrid"
      ? keypair.mode
      : "hybrid";

  const form = useForm<z.infer<typeof sendAndSignTxFormSchema>>({
    resolver: zodResolver(sendAndSignTxFormSchema),
    defaultValues: {
      receiverAddress: "",
      message: "",
      amount: "",
      privateKey:
        keypair.private_key && keypair.private_key !== "0x"
          ? keypair.private_key
          : "",
      algorithm: initialAlgorithm,
      mode: initialMode,
    },
  });

  useEffect(() => {
    if (keypair.private_key && keypair.private_key !== "0x") {
      form.setValue("privateKey", keypair.private_key);
    }
    if (keypair.algorithm) {
      form.setValue(
        "algorithm",
        keypair.algorithm.replace("Hybrid-Secp256k1-", "") as z.infer<
          typeof sendAndSignTxFormSchema
        >["algorithm"],
      );
    }
    if (keypair.mode === "single" || keypair.mode === "hybrid") {
      form.setValue("mode", keypair.mode);
    }
  }, [keypair, form]);

  const sendAndSignTx = useSendAndSignTransaction();
  const { setTxResult } = useTxResultStore();
  const { address: connectedAddress, isConnected, chain } = useConnection();

  const [formError, setFormError] = useState("");
  const [successMessage, setSuccessMessage] = useState("");

  const selectedAlgorithm = form.watch("algorithm");
  const selectedMode = form.watch("mode");
  const oracleSafe = isOracleUrlSafe();
  const chainBlocked = isConnected && !isAllowedChain(chain?.id);

  const onSubmit = async (values: z.infer<typeof sendAndSignTxFormSchema>) => {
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
    if (!burner) {
      setFormError("Create a temporary burner key first.");
      return;
    }
    if (isSameAddress(burner.address, connectedAddress)) {
      setFormError(
        "Rejected: your personal wallet cannot be used as the sender. Create a new burner key.",
      );
      return;
    }
    if (isOwnWalletKey(values.privateKey, connectedAddress)) {
      setFormError(
        "Rejected: do not enter your personal wallet private key. Use the temporary burner keypair.",
      );
      return;
    }
    if (isSameAddress(values.receiverAddress, burner.address)) {
      setFormError("Receiver address must be different from your burner address.");
      return;
    }

    try {
      const payload = {
        sender: burner.address,
        receiver: values.receiverAddress,
        message: values.message,
        amount: parseEther(values.amount).toString(),
        private_key: values.privateKey,
        algorithm:
          values.mode === "hybrid"
            ? "Hybrid-Secp256k1-" + values.algorithm
            : values.algorithm,
        mode: values.mode,
      };

      const { data } = await sendAndSignTx.mutateAsync(payload);

      setTxResult(data);
      window.dispatchEvent(new CustomEvent("balance-updated"));
      setSuccessMessage("Transaction signed and submitted.");
    } catch (err: unknown) {
      const e = err as Error;
      console.error(e);
      setFormError(e.message || "Transaction failed. Check burner balance and inputs.");
    }
  };

  return (
    <>
      <Card className="max-h-fit gap-3 border-input shadow-sm bg-background animate-in fade-in slide-in-from-top-4 duration-500">
        <CardHeader>
          <CardTitle className="text-base">Send Transaction</CardTitle>
          <CardDescription>
            Signs from your temporary burner account. Personal wallet keys are rejected.
          </CardDescription>
        </CardHeader>
        {(formError || successMessage) && (
          <div className="px-6 pb-4">
            {formError && (
              <p className="text-destructive text-sm" role="alert">{formError}</p>
            )}
            {successMessage && (
              <p className="text-foreground text-sm font-medium" role="status">{successMessage}</p>
            )}
          </div>
        )}
        <CardContent>
          <div>
            <Form {...form}>
              <form
                onSubmit={form.handleSubmit(onSubmit)}
                className="space-y-6"
              >
                <FormField
                  control={form.control}
                  name="algorithm"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-sm text-foreground font-semibold">
                        Signature Algorithm
                      </FormLabel>
                      <Select
                        disabled={
                          Boolean(keypair.public_key && keypair.public_key !== "0x")
                        }
                        onValueChange={(value) => {
                          field.onChange(value);
                          if (value === "ECDSA") {
                            form.setValue("mode", "single");
                          }
                        }}
                        value={field.value}
                        defaultValue={field.value}
                      >
                        <FormControl className="w-full">
                          <SelectTrigger>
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
                      <FormLabel className="text-sm text-foreground font-semibold">
                        Mode
                      </FormLabel>
                      <Select
                        disabled={
                          Boolean(keypair.public_key && keypair.public_key !== "0x")
                        }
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
                          <SelectItem value="single">Single Scheme</SelectItem>
                          <SelectItem
                            value="hybrid"
                            disabled={selectedAlgorithm === "ECDSA"}
                          >
                            Hybrid Scheme (Secp256k1 + PQC)
                          </SelectItem>
                        </SelectContent>
                      </Select>

                      <FormMessage />
                    </FormItem>
                  )}
                />
                <FormField
                  control={form.control}
                  name="receiverAddress"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-sm text-foreground font-semibold">
                        Receiver Address
                      </FormLabel>
                      <FormControl>
                        <Input placeholder="0x..." {...field} />
                      </FormControl>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <div className="grid grid-cols-2 gap-4">
                  <FormField
                    control={form.control}
                    name="amount"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-sm text-foreground font-semibold">
                          Amount (ETH)
                        </FormLabel>
                        <FormControl>
                          <Input
                            type="number"
                            step="0.000000000000000001"
                            placeholder="0.01"
                            {...field}
                          />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                  <FormField
                    control={form.control}
                    name="message"
                    render={({ field }) => (
                      <FormItem>
                        <FormLabel className="text-sm text-foreground font-semibold">
                          Message (Data)
                        </FormLabel>
                        <FormControl>
                          <Input placeholder="Hello Blockchain" {...field} />
                        </FormControl>
                        <FormMessage />
                      </FormItem>
                    )}
                  />
                </div>
                <FormField
                  control={form.control}
                  name="privateKey"
                  render={({ field }) => (
                    <FormItem>
                      <FormLabel className="text-sm text-foreground font-semibold">
                        Temporary Keypair Private Key
                      </FormLabel>
                      <FormControl>
                        <Input
                          type="password"
                          readOnly
                          placeholder="Generated automatically from your temporary keypair"
                          {...field}
                        />
                      </FormControl>
                      <p className="text-xs text-muted-foreground">
                        {selectedMode === "hybrid"
                          ? `Filled automatically using your burner key and ${selectedAlgorithm}. Do not paste your personal wallet key.`
                          : `Filled automatically from your temporary ${selectedAlgorithm} keypair.`}
                      </p>
                      <FormMessage />
                    </FormItem>
                  )}
                />
                <div className="flex justify-end">
                  <Button
                    className="w-full cursor-pointer"
                    type="submit"
                    disabled={
                      sendAndSignTx.isPending ||
                      !oracleSafe ||
                      chainBlocked ||
                      !burner
                    }
                  >
                    {sendAndSignTx.isPending ? (
                      <Spinner />
                    ) : (
                      "Sign & Send Transaction"
                    )}
                  </Button>
                </div>
              </form>
            </Form>
          </div>
        </CardContent>
      </Card>
    </>
  );
};

export default TransactionForm;
