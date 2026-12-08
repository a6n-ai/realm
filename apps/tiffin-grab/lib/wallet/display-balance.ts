import { cache } from "@/lib/runtime/request-cache";
import { walletService } from "@/lib/wallet/wallet.service";

// Display-only. Money paths call walletService.balance directly.
export const displayBalance = cache((userId: bigint) => walletService.balance(userId));
