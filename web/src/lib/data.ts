"use client";

import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { erc20Abi, type Address } from "viem";
import { useAccount, usePublicClient } from "wagmi";
import { optionsAbi } from "@/generated/abis";
import { CHAIN_ID, DEPLOYMENT } from "./config";

const PAGE = 200n;
const REFRESH = 20_000;

export type Market = { ticker: string; name: string; token: Address; decimals: number };

export const OptionState = { None: 0, Offered: 1, Active: 2, Exercised: 3, Expired: 4, Cancelled: 5 } as const;

export type Option = {
  id: number;
  writer: Address;
  expiry: number;
  buyBy: number;
  kind: number;
  state: number;
  holder: Address;
  feeBps: number;
  token: Address;
  size: bigint;
  strike: bigint;
  premium: bigint;
  collateral: bigint;
};

/** Seconds since epoch, ticking. */
export function useNow(every = 15_000) {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const t = setInterval(() => setNow(Math.floor(Date.now() / 1000)), every);
    return () => clearInterval(t);
  }, [every]);
  return now;
}

function useClient() {
  return usePublicClient({ chainId: CHAIN_ID });
}

export type Client = NonNullable<ReturnType<typeof useClient>>;
type Read = { address: Address; abi: readonly unknown[]; functionName: string; args?: readonly unknown[] };
type Result = { status: "success" | "failure"; result?: unknown; error?: unknown };

/** Batched reads through Multicall3 where the chain has it, one by one otherwise (the local demo chain). */
async function readMany(client: Client, contracts: readonly Read[]): Promise<Result[]> {
  if (client.chain?.contracts?.multicall3) {
    return (await client.multicall({ allowFailure: true, contracts: contracts as never })) as Result[];
  }
  return Promise.all(
    contracts.map((c) =>
      client.readContract(c as never).then(
        (result): Result => ({ status: "success", result }),
        (error): Result => ({ status: "failure", error }),
      ),
    ),
  );
}

/**
 * Every stock the desk has listed. Read from the contract, so a market listed later through the timelock shows up
 * without a new site build; names come from the deployment file, or the token itself.
 */
export function useMarkets() {
  const client = useClient();
  const d = DEPLOYMENT;
  return useQuery({
    queryKey: ["markets", CHAIN_ID],
    enabled: Boolean(client && d),
    refetchInterval: 60_000,
    queryFn: async (): Promise<Market[]> => {
      const tokens = (await client!.readContract({ address: d!.options, abi: optionsAbi, functionName: "tokens" })) as readonly Address[];
      const reads = await readMany(client!, tokens.flatMap((t) => [
        { address: d!.options, abi: optionsAbi, functionName: "markets", args: [t] } as const,
        { address: t, abi: erc20Abi, functionName: "symbol" } as const,
        { address: t, abi: erc20Abi, functionName: "name" } as const,
      ]));
      const known = Object.entries(d!.markets);
      const out: Market[] = [];
      tokens.forEach((token, i) => {
        const m = reads[i * 3].result as readonly [boolean, boolean, number] | undefined;
        if (!m?.[0]) return; // delisted
        const entry = known.find(([, k]) => k.token.toLowerCase() === token.toLowerCase());
        const symbol = (reads[i * 3 + 1].result as string | undefined) ?? "?";
        out.push({
          ticker: entry?.[0] ?? symbol.toUpperCase(),
          name: entry?.[1].name ?? ((reads[i * 3 + 2].result as string | undefined) || symbol),
          token,
          decimals: Number(m[2]),
        });
      });
      return out;
    },
  });
}

export function useOptions() {
  const client = useClient();
  const d = DEPLOYMENT;
  return useQuery({
    queryKey: ["options", CHAIN_ID],
    enabled: Boolean(client && d),
    refetchInterval: REFRESH,
    queryFn: async (): Promise<Option[]> => {
      const count = await client!.readContract({ address: d!.options, abi: optionsAbi, functionName: "count" });
      const out: Option[] = [];
      for (let from = 0n; from < count; from += PAGE) {
        const page = await client!.readContract({ address: d!.options, abi: optionsAbi, functionName: "list", args: [from, from + PAGE] });
        page.forEach((o, i) =>
          out.push({
            ...o,
            id: Number(from) + i,
            expiry: Number(o.expiry),
            buyBy: Number(o.buyBy),
            kind: Number(o.kind),
            state: Number(o.state),
            feeBps: Number(o.feeBps),
          }),
        );
      }
      return out;
    },
  });
}

/** Wallet balances: native HYPE ("HYPE"), wrapped HYPE ("WHYPE") and every listed stock by ticker. */
export function useBalances(markets: Market[] | undefined) {
  const client = useClient();
  const { address } = useAccount();
  const d = DEPLOYMENT;
  return useQuery({
    queryKey: ["balances", CHAIN_ID, address, (markets ?? []).map((m) => m.token).join()],
    enabled: Boolean(client && d && address && markets),
    refetchInterval: REFRESH,
    queryFn: async (): Promise<Record<string, bigint>> => {
      const tokens: [string, Address][] = [["WHYPE", d!.whype], ...markets!.map((m) => [m.ticker, m.token] as [string, Address])];
      const [hype, reads] = await Promise.all([
        client!.getBalance({ address: address! }),
        readMany(client!, tokens.map(([, a]) => ({ address: a, abi: erc20Abi, functionName: "balanceOf", args: [address!] }) as const)),
      ]);
      return { HYPE: hype, ...Object.fromEntries(tokens.map(([t], i) => [t, reads[i].status === "success" ? (reads[i].result as bigint) : 0n])) };
    },
  });
}

/** Buy-and-burn totals, for the token panel. */
export function useBurns() {
  const client = useClient();
  const d = DEPLOYMENT;
  return useQuery({
    queryKey: ["burns", CHAIN_ID],
    enabled: Boolean(client && d),
    refetchInterval: 60_000,
    queryFn: async () => {
      const abi = [
        { type: "function", name: "totalBurned", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
        { type: "function", name: "totalSpent", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }] },
      ] as const;
      const [burned, spent] = await Promise.all([
        client!.readContract({ address: d!.buyBurn, abi, functionName: "totalBurned" }),
        client!.readContract({ address: d!.buyBurn, abi, functionName: "totalSpent", args: [d!.whype] }),
      ]);
      return { burned, spentHype: spent };
    },
  });
}

export function marketOf(markets: Market[] | undefined, token: Address | undefined) {
  if (!token || !markets) return undefined;
  return markets.find((m) => m.token.toLowerCase() === token.toLowerCase());
}
