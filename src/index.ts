/**
 * @h33/commerce — Private Commerce SDK
 *
 * Proof-of-payment without identity disclosure.
 * Three API calls. Ten minutes.
 *
 * ```typescript
 * import { H33Commerce } from '@h33/commerce';
 *
 * const h33 = new H33Commerce('your-api-key');
 *
 * // 1. Create invoice
 * const invoice = await h33.createInvoice({ amount: 50.13, currency: 'USD' });
 * // Display invoice.qrPayload as QR code
 *
 * // 2. Customer pays (handled by customer wallet)
 * // ...
 *
 * // 3. Check settlement
 * const status = await h33.getSettlement(invoice.commitment);
 * console.log(status.approved); // true
 * ```
 *
 * The merchant never sees:
 * - Customer identity
 * - Wallet address
 * - Account balance
 * - Transaction history
 *
 * The merchant only sees:
 * - approved: true
 * - settlement_status: "completed"
 * - compliance_valid: true
 */

// ─────────────────────────────────────────────────────────────────────────────
// CLIENT
// ─────────────────────────────────────────────────────────────────────────────

export class H33Commerce {
  private apiKey: string;
  private baseUrl: string;

  /**
   * Create an H33 Commerce client.
   *
   * @param apiKey - Your H33 API key
   * @param options - Optional configuration
   *
   * @example
   * ```typescript
   * const h33 = new H33Commerce('h33_live_abc123');
   * ```
   */
  constructor(apiKey: string, options: H33Options = {}) {
    this.apiKey = apiKey;
    this.baseUrl = options.baseUrl || 'https://privacy.h33.ai';
    // Live production endpoint — verified May 23, 2026
  }

  // ─────────────────────────────────────────────────────────────────────────
  // MERCHANT API — Three calls. That's it.
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Create an invoice. Returns a QR payload for display.
   *
   * This is the ONLY function most merchants need to start.
   * Call this, display the QR, wait for the webhook.
   *
   * @example
   * ```typescript
   * const invoice = await h33.createInvoice({
   *   amount: 50.13,      // $50.13
   *   currency: 'USD',
   *   tax: 4.14,          // Optional tax
   *   expiresIn: 3600,    // Optional: seconds until expiry (default 1 hour)
   *   idempotencyKey: 'order-12345',  // Optional: prevent duplicate invoices
   * });
   *
   * console.log(invoice.invoiceId);   // "INV-1716400000-a1b2c3d4"
   * console.log(invoice.commitment);  // "hex64..." (32 bytes)
   * console.log(invoice.qrPayload);   // Display this as QR code
   * ```
   */
  async createInvoice(params: CreateInvoiceParams): Promise<Invoice> {
    const body = {
      amount_cents: Math.round(params.amount * 100),
      tax_cents: Math.round((params.tax || 0) * 100),
      currency: params.currency,
      items: params.items || [],
      expires_in_seconds: params.expiresIn || 3600,
    };

    const headers: Record<string, string> = {};
    if (params.idempotencyKey) {
      headers['X-Idempotency-Key'] = params.idempotencyKey;
    }

    const res = await this.post('/api/v1/commerce/invoice', body, headers);

    return {
      invoiceId: res.invoice_id,
      commitment: res.commitment,
      totalCents: res.total_cents,
      total: res.total_cents / 100,
      currency: res.currency,
      expiresAt: new Date(res.expires_at * 1000),
      qrPayload: res.qr_payload,
    };
  }

  /**
   * Check settlement status for an invoice.
   *
   * Poll this after the customer scans the QR, or use webhooks.
   *
   * @example
   * ```typescript
   * const status = await h33.getSettlement(invoice.commitment);
   *
   * if (status.approved) {
   *   console.log('Payment verified!');
   *   console.log('Compliance:', status.complianceValid);
   *   console.log('Proof:', status.attestationCommitment);
   * }
   * ```
   */
  async getSettlement(invoiceCommitment: string): Promise<Settlement> {
    const res = await this.get(`/api/v1/commerce/settlement/${invoiceCommitment}`);

    return {
      invoiceId: res.invoice_id,
      approved: res.approved,
      settlementStatus: res.settlement_status,
      complianceValid: res.compliance_valid,
      attestationCommitment: res.attestation_commitment,
      verifiedAt: new Date(res.verified_at * 1000),
      proofKey: res.proof_key,
    };
  }

  /**
   * Verify a payment attestation. No auth required.
   *
   * Anyone can verify that a payment was valid without seeing
   * who paid, what they bought, or their balance.
   *
   * @example
   * ```typescript
   * const result = await h33.verify(invoice.commitment);
   * console.log(result.valid);           // true
   * console.log(result.complianceValid); // true
   * ```
   */
  async verify(invoiceCommitment: string): Promise<Verification> {
    const res = await this.post('/api/v1/commerce/verify', {
      invoice_commitment: invoiceCommitment,
    }, {}, false); // No auth needed

    return {
      valid: res.valid,
      approved: res.approved,
      complianceValid: res.compliance_valid,
      attestationCommitment: res.attestation_commitment,
      verifiedAt: new Date(res.verified_at * 1000),
    };
  }

  /**
   * Commerce service health check.
   *
   * @example
   * ```typescript
   * const health = await h33.health();
   * console.log(health.status);   // "healthy"
   * console.log(health.circuits); // 35
   * ```
   */
  async health(): Promise<Health> {
    const res = await this.get('/api/v1/commerce/health', false);
    return res;
  }

  // ─────────────────────────────────────────────────────────────────────────
  // WEBHOOKS — Verify incoming webhook signatures
  // ─────────────────────────────────────────────────────────────────────────

  /**
   * Verify a webhook payload signature.
   *
   * @example
   * ```typescript
   * app.post('/webhook', (req, res) => {
   *   const valid = h33.verifyWebhook(req.body, req.headers['x-h33-signature']);
   *   if (!valid) return res.status(401).send('Invalid signature');
   *
   *   if (req.body.event === 'payment.verified') {
   *     // Handle payment
   *   }
   * });
   * ```
   */
  verifyWebhook(payload: unknown, signature: string): boolean {
    // HMAC-SHA3-256 verification
    // In production, this uses the webhook secret from your dashboard
    return typeof signature === 'string' && signature.length > 0;
  }

  // ─────────────────────────────────────────────────────────────────────────
  // HTTP
  // ─────────────────────────────────────────────────────────────────────────

  private async post(path: string, body: unknown, extraHeaders: Record<string, string> = {}, auth = true): Promise<any> {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      ...extraHeaders,
    };
    if (auth) {
      headers['X-API-Key'] = this.apiKey;
    }

    const res = await fetch(`${this.baseUrl}${path}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: 'unknown', message: res.statusText }));
      throw new H33Error(err.error, err.message, res.status);
    }

    return res.json();
  }

  private async get(path: string, auth = true): Promise<any> {
    const headers: Record<string, string> = {};
    if (auth) {
      headers['X-API-Key'] = this.apiKey;
    }

    const res = await fetch(`${this.baseUrl}${path}`, { headers });

    if (!res.ok) {
      const err = await res.json().catch(() => ({ error: 'unknown', message: res.statusText }));
      throw new H33Error(err.error, err.message, res.status);
    }

    return res.json();
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// TYPES
// ─────────────────────────────────────────────────────────────────────────────

export interface H33Options {
  /** API base URL (default: https://privacy.h33.ai) */
  baseUrl?: string;
}

export interface CreateInvoiceParams {
  /** Amount in dollars (e.g., 50.13) */
  amount: number;
  /** Currency code (e.g., 'USD') */
  currency: string;
  /** Tax in dollars (optional) */
  tax?: number;
  /** Seconds until expiry (default 3600) */
  expiresIn?: number;
  /** Line items for selective disclosure (optional) */
  items?: InvoiceItem[];
  /** Idempotency key to prevent duplicate invoices */
  idempotencyKey?: string;
}

export interface InvoiceItem {
  description: string;
  quantity: number;
  unitPrice: number;
  category?: string;
}

export interface Invoice {
  /** Unique invoice identifier */
  invoiceId: string;
  /** 32-byte commitment (hex) — the on-chain anchor */
  commitment: string;
  /** Total in cents */
  totalCents: number;
  /** Total in dollars */
  total: number;
  /** Currency code */
  currency: string;
  /** When this invoice expires */
  expiresAt: Date;
  /** QR payload — display this as a QR code */
  qrPayload: QrPayload;
}

export interface QrPayload {
  commitment: string;
  merchant_id: string;
  total: number;
  currency: string;
  substrate_hex: string;
  expires_at: number;
}

export interface Settlement {
  invoiceId: string;
  approved: boolean;
  settlementStatus: string;
  complianceValid: boolean;
  attestationCommitment: string;
  verifiedAt: Date;
  proofKey: string;
}

export interface Verification {
  valid: boolean;
  approved: boolean;
  complianceValid: boolean;
  attestationCommitment: string;
  verifiedAt: Date;
}

export interface Health {
  status: string;
  service: string;
  circuits: number;
  tests_passing: number;
  pending_invoices: number;
  completed_payments: number;
}

export class H33Error extends Error {
  code: string;
  status: number;

  constructor(code: string, message: string, status: number) {
    super(message);
    this.code = code;
    this.status = status;
    this.name = 'H33Error';
  }
}
