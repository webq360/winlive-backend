export class PayStationError extends Error {}

export function payStationConfig() {
  const merchantId = process.env.PAYSTATION_MERCHANT_ID;
  const password = process.env.PAYSTATION_PASSWORD;
  const frontend = process.env.FRONTEND_CUSTOMER_URL;
  const sandbox = process.env.PAYSTATION_IS_SANDBOX === 'true';
  const expectedOrigin = sandbox ? 'https://sandbox.paystation.com.bd' : 'https://api.paystation.com.bd';
  const origin = (process.env.PAYSTATION_BASE_URL || expectedOrigin).replace(/\/+$/, '');
  if (!merchantId || !password || !frontend || origin !== expectedOrigin) {
    throw new PayStationError('PayStation configuration is unavailable.');
  }
  return { merchantId, password, frontend, origin };
}

export async function payStationRequest<T>(path: '/initiate-payment' | '/transaction-status', body: Record<string, string>) {
  const { origin, merchantId } = payStationConfig();
  try {
    const response = await fetch(origin + path, {
      method: 'POST',
      redirect: 'error',
      headers: { Accept: 'application/json', merchantId },
      body: new URLSearchParams(body),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) throw new Error();
    return await response.json() as T;
  } catch {
    throw new PayStationError('PayStation is unavailable. Please try again.');
  }
}
