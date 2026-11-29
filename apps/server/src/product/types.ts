export type Product = "pinpoint" | "omotenashi" | (string & {});
export type PlanId = "free" | "pro" | "venue" | (string & {});
export type WorkspaceKind = "personal" | "venue";
export type MembershipRole = "owner" | "staff";
export type Meter = "reviews" | "voiceSeconds" | "aiOperations" | (string & {});

export interface PlanDefinition {
  id: PlanId;
  product: Product;
  priceId?: string;
  /** Amount in the smallest currency unit. This is metadata, not a grant. */
  priceMinor?: number;
  currency?: string;
  allowances: Record<string, number>;
  maxStaff?: number;
  billingWindow: "month";
}

export interface CoreOptions {
  /** Omit to fail closed to Free for every account. */
  billingProvider?: "stripe";
  plans?: PlanDefinition[];
  login?: {
    maxFailures?: number;
    windowMs?: number;
    lockMs?: number;
  };
  sessionTtlMs?: number;
  reservationTtlMs?: number;
}

export interface SignupResult {
  accountId: string;
  workspaceId: string;
  sessionToken: string;
  /** This is the only time this value is returned for signup. Store it securely. */
  recoverySecret: string;
}

export interface LoginResult {
  accountId: string;
  sessionToken: string;
}

export interface AccountView {
  id: string;
  email: string;
  createdAtMs: number;
}

export interface AccessView {
  product: Product;
  subjectId: string;
  planId: PlanId;
  priceId?: string;
  status: "free" | "active" | "trialing" | "past_due" | "canceled" | "refunded";
  currentPeriodEndMs?: number;
  cancelAtPeriodEnd: boolean;
  allowances: Record<string, number>;
  maxStaff?: number;
}

export interface VerifiedSubscriptionSnapshot {
  /** Must be true. The integration must set this only after Stripe retrieval/signature verification. */
  verified: true;
  provider: "stripe";
  eventId: string;
  eventCreatedAtMs: number;
  accountId?: string;
  workspaceId?: string;
  product: Product;
  providerCustomerId: string;
  providerSubscriptionId: string;
  /** Stripe subscription creation timestamp, used to reject events for replaced subscriptions. */
  subscriptionCreatedAtMs?: number;
  priceId: string;
  planId: PlanId;
  status: "active" | "trialing" | "past_due" | "canceled" | "incomplete" | "unpaid";
  currentPeriodEndMs?: number;
  cancelAtPeriodEnd?: boolean;
  refundedAtMs?: number;
  /** Optional provider state version. It must be monotonic for the same subscription. */
  stateVersionMs?: number;
}

export interface UsageReservationResult {
  reservationId: string;
  logicalRequestId: string;
  subjectId: string;
  meter: string;
  amount: number;
  status: "reserved" | "committed" | "released";
  periodStartMs: number;
  allowance: number;
  used: number;
  remaining: number;
  retry: boolean;
}

export interface ExportedAccount {
  account: AccountView;
  workspaces: Array<{ id: string; name: string; kind: WorkspaceKind; role: MembershipRole; createdAtMs: number }>;
  devices: Array<{ id: string; label: string; createdAtMs: number; revokedAtMs?: number }>;
  subscriptions: Array<Record<string, unknown>>;
  usage: Array<Record<string, unknown>>;
}
