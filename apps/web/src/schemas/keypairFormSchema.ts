import { allAlgorithms, signatureAlgorithmMode } from "@/constants";
import z from "zod";

export const generateKeypairFormSchema = z.object({
  algorithm: z.enum(allAlgorithms, { error: "Invalid algorithm" }),
  mode: z.enum(signatureAlgorithmMode, {
    error: "Mode is required",
  }),
});
