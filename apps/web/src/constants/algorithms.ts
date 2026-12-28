export const pqcAlgorithms = [
  "ML-DSA-44",
  "ML-DSA-65",
  "ML-DSA-87",
  "Falcon-512",
  "Falcon-1024",
  "MAYO-1",
  "MAYO-3",
  "MAYO-5",
  "SNOVA_I_K",
  "SNOVA_III_K",
  "SNOVA_V_K",
] as const;

export const signatureAlgorithmMode: Readonly<["single", "hybrid"]> = [
  "single",
  "hybrid",
];

export const allAlgorithms = ["ECDSA", ...pqcAlgorithms] as const;
