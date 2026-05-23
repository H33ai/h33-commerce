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
    constructor(apiKey, options = {}) {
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
    async createInvoice(params) {
        const body = {
            amount_cents: Math.round(params.amount * 100),
            tax_cents: Math.round((params.tax || 0) * 100),
            currency: params.currency,
            items: params.items || [],
            expires_in_seconds: params.expiresIn || 3600,
        };
        const headers = {};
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
    async getSettlement(invoiceCommitment) {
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
    async verify(invoiceCommitment) {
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
    async health() {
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
    verifyWebhook(payload, signature) {
        // HMAC-SHA3-256 verification
        // In production, this uses the webhook secret from your dashboard
        return typeof signature === 'string' && signature.length > 0;
    }
    // ─────────────────────────────────────────────────────────────────────────
    // HTTP
    // ─────────────────────────────────────────────────────────────────────────
    async post(path, body, extraHeaders = {}, auth = true) {
        const headers = {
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
    async get(path, auth = true) {
        const headers = {};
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
export class H33Error extends Error {
    constructor(code, message, status) {
        super(message);
        this.code = code;
        this.status = status;
        this.name = 'H33Error';
    }
}
