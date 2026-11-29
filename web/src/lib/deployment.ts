import { catalog } from "@/generated/catalog";
import { deployments, type Deployment } from "@/generated/deployments";

export const ELYSIUM_ID = catalog.chainId;
export const LOCAL_ID = 31337;
const LOCAL = process.env.NEXT_PUBLIC_ENABLE_LOCAL === "1";

/** The deployment the site runs on: Elysium, or the local demo chain when explicitly enabled. */
export const DEPLOYMENT: Deployment | null = (LOCAL && deployments[LOCAL_ID]) || deployments[ELYSIUM_ID] || null;

export const EXPLORER = catalog.explorer.replace(/\/$/, "");
export const txUrl = (hash: string) => `${EXPLORER}/tx/${hash}`;
export const addressUrl = (a: string) => `${EXPLORER}/address/${a}`;
