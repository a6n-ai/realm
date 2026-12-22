import type { PayoutCandidate } from "@/lib/services/customer-payouts.service.d1";


export type Candidate = PayoutCandidate & { added?: boolean };
