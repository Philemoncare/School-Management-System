import { Injectable, Logger } from '@nestjs/common';

export interface PythonHealth {
  reachable: boolean;
  baseUrl: string;
  status?: string;
  version?: string;
  capabilities?: Record<string, boolean>;
  error?: string;
}

/**
 * Talks to the FastAPI sidecar in `python-services/`.
 *
 * QR generation and attendance analytics are performed by Python so every
 * surface (live ID card preview, printed PDF, attendance dashboards and PDF
 * reports) shares one real-time engine. Callers get `null` when the sidecar is
 * unavailable so they can either fall back explicitly or report the outage -
 * failures are never disguised as a successful Python response.
 */
@Injectable()
export class PythonClientService {
  private readonly logger = new Logger(PythonClientService.name);

  baseUrl() {
    return (process.env.PYTHON_SERVICE_URL || process.env.PYTHON_QR_SERVICE_URL || 'http://127.0.0.1:8001')
      .trim()
      .replace(/\/+$/, '');
  }

  private headers(extra: Record<string, string> = {}) {
    const headers: Record<string, string> = { ...extra };
    const key = (process.env.PYTHON_SERVICE_API_KEY || '').trim();
    if (key) headers['x-api-key'] = key;
    return headers;
  }

  async health(): Promise<PythonHealth> {
    const baseUrl = this.baseUrl();
    try {
      const response = await fetch(`${baseUrl}/health`, {
        headers: this.headers(),
        signal: AbortSignal.timeout(Number(process.env.PYTHON_SERVICE_TIMEOUT_MS || 4000)),
      });
      if (!response.ok) {
        return { reachable: false, baseUrl, error: `Python service responded with HTTP ${response.status}` };
      }
      const body: any = await response.json();
      return {
        reachable: true,
        baseUrl,
        status: body?.status,
        version: body?.version,
        capabilities: body?.capabilities,
      };
    } catch (error: any) {
      return { reachable: false, baseUrl, error: String(error?.message || error) };
    }
  }

  async generateQrPng(
    data: string,
    options: { size?: number; errorCorrection?: 'L' | 'M' | 'Q' | 'H' } = {},
  ): Promise<Buffer | null> {
    const value = String(data || '').trim();
    if (!value) return null;
    const params = new URLSearchParams({
      data: value,
      size: String(Math.max(64, Math.min(2048, options.size || 420))),
      errorCorrection: options.errorCorrection || 'M',
      format: 'png',
    });
    try {
      const response = await fetch(`${this.baseUrl()}/qr?${params.toString()}`, {
        headers: this.headers(),
        signal: AbortSignal.timeout(Number(process.env.PYTHON_SERVICE_TIMEOUT_MS || 5000)),
      });
      if (!response.ok) {
        this.logger.warn(`Python QR generation failed with HTTP ${response.status}`);
        return null;
      }
      const buffer = Buffer.from(await response.arrayBuffer());
      return buffer.length > 0 ? buffer : null;
    } catch (error: any) {
      this.logger.warn(`Python QR service unavailable: ${error?.message || error}`);
      return null;
    }
  }

  async generateQrDataUrl(data: string, options: { size?: number } = {}): Promise<string | null> {
    const png = await this.generateQrPng(data, { size: options.size || 420 });
    return png ? `data:image/png;base64,${png.toString('base64')}` : null;
  }

  async analyzeAttendance(payload: Record<string, any>): Promise<any | null> {
    try {
      const response = await fetch(`${this.baseUrl()}/analytics/attendance`, {
        method: 'POST',
        headers: this.headers({ 'content-type': 'application/json' }),
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(Number(process.env.PYTHON_ANALYTICS_TIMEOUT_MS || 20000)),
      });
      if (!response.ok) {
        const detail = await response.text().catch(() => '');
        this.logger.warn(`Python attendance analytics failed with HTTP ${response.status}: ${detail.slice(0, 160)}`);
        return null;
      }
      return await response.json();
    } catch (error: any) {
      this.logger.warn(`Python analytics service unavailable: ${error?.message || error}`);
      return null;
    }
  }
}
