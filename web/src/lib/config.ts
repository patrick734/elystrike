import { createConfig, http, injected } from "wagmi";
import { defineChain } from "viem";
import { catalog } from "@/generated/catalog";
import { DEPLOYMENT, ELYSIUM_ID, EXPLORER, LOCAL_ID } from "./deployment";

export { DEPLOYMENT, EXPLORER, LOCAL_ID, ELYSIUM_ID, addressUrl, txUrl } from "./deployment";
export const RPC_URL = process.env.NEXT_PUBLIC_RPC_URL || catalog.rpcUrl;

const HYPE = { name: "HYPE", symbol: "HYPE", decimals: 18 } as const;

export const elysium = defineChain({
  id: ELYSIUM_ID,
  name: catalog.chainName,
  nativeCurrency: HYPE,
  rpcUrls: { default: { http: [RPC_URL] } },
  blockExplorers: { default: { name: "Elysium Explorer", url: EXPLORER } },
  contracts: { multicall3: { address: "0xcA11bde05977b3631167028862bE2a173976CA11" } },
});

const localChain = defineChain({
  id: LOCAL_ID,
  name: process.env.NEXT_PUBLIC_LOCAL_NAME || "Local",
  nativeCurrency: HYPE,
  rpcUrls: { default: { http: [process.env.NEXT_PUBLIC_LOCAL_RPC || "http://127.0.0.1:8545"] } },
});

export const CHAIN = DEPLOYMENT?.chainId === LOCAL_ID ? localChain : elysium;
export const CHAIN_ID = CHAIN.id;

export const wagmiConfig = createConfig({
  chains: [CHAIN],
  connectors: [injected()],
  transports: { [CHAIN.id]: http(CHAIN.rpcUrls.default.http[0], { batch: true }) } as never,
  // Static export: render the server markup first, then reconnect the wallet (no hydration mismatch).
  ssr: true,
});
