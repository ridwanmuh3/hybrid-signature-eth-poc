import { createConfig, http } from "wagmi";
import { foundrynet, sepolianet } from "./chainnet/index";

const chains = import.meta.env.PROD
  ? ([sepolianet, foundrynet] as const)
  : ([foundrynet, sepolianet] as const);

export const config = createConfig({
  chains,
  transports: {
    [foundrynet.id]: http(),
    [sepolianet.id]: http(),
  },
});
