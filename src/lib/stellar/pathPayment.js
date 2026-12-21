import { Asset, Operation } from '@stellar/stellar-sdk';
import { HORIZON_URL } from '@/lib/config/chain';

export const SUPPORTED_ASSETS = Object.freeze(['XLM', 'USDC', 'EURC']);
const ISSUERS = {
  XLM: null,
  USDC: process.env.NEXT_PUBLIC_USDC_ISSUER || (process.env.NEXT_PUBLIC_STELLAR_NETWORK === 'PUBLIC' ? 'GA5ZSEJYB37JDD5G3LYVYF77RD7QFGHSXPJNKXJFUMIVYQ33HE6IGM4Y' : 'GBBD47IF6LWK7P7MDEVSCWRZDPOVPOFWLYERWFBN4JSE3OUQTISLV5EX'),
  EURC: process.env.NEXT_PUBLIC_EURC_ISSUER || process.env.NEXT_PUBLIC_USDC_ISSUER || (process.env.NEXT_PUBLIC_STELLAR_NETWORK === 'PUBLIC' ? 'GA5ZSEJYB37JDD5G3LYVYF77RD7QFGHSXPJNKXJFUMIVYQ33HE6IGM4Y' : 'GBBD47IF6LWK7P7MDEVSCWRZDPOVPOFWLYERWFBN4JSE3OUQTISLV5EX'),
};

export function resolveAsset(asset) {
  const code = typeof asset === 'string' ? asset.toUpperCase() : asset?.code?.toUpperCase();
  if (!SUPPORTED_ASSETS.includes(code) || (code !== 'XLM' && !ISSUERS[code])) throw new Error('Unsupported or unconfigured asset');
  return { code, issuer: ISSUERS[code], stellar: code === 'XLM' ? Asset.native() : new Asset(code, ISSUERS[code]) };
}

export async function estimateStrictReceive({ destinationAsset, destinationAmount, sourceAsset = 'XLM', horizonUrl = HORIZON_URL, fetchImpl = fetch }) {
  const destination = resolveAsset(destinationAsset);
  const source = resolveAsset(sourceAsset);
  const params = new URLSearchParams({ destination_amount: String(destinationAmount), source_assets: source.code === 'XLM' ? 'native' : `${source.code}:${source.issuer}` });
  const response = await fetchImpl(`${horizonUrl}/paths/strict-receive?${params}`);
  if (!response.ok) throw new Error(`Path estimate failed (${response.status})`);
  const record = (await response.json())._embedded?.records?.[0];
  if (!record) throw new Error('No Stellar path found for the requested asset pair');
  return { sourceAmount: record.source_amount, destinationAmount: String(destinationAmount), path: record.path || [], source, destination };
}

export function buildStrictReceiveOperation({ buyerAddress, destinationAddress, quote, slippage = 0.01 }) {
  const max = (Number(quote.sourceAmount) * (1 + Math.min(Math.max(Number(slippage), 0), 0.01))).toFixed(7);
  return Operation.pathPaymentStrictReceive({
    sendAsset: quote.source.stellar,
    sendMax: max,
    destination: destinationAddress || buyerAddress,
    destAsset: quote.destination.stellar,
    destAmount: quote.destinationAmount,
    path: quote.path.map((asset) => asset.asset_type === 'native' ? Asset.native() : new Asset(asset.asset_code, asset.asset_issuer)),
  });
}
