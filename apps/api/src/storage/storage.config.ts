import { registerAs } from "@nestjs/config";

export interface StorageConfig {
  enabled: boolean;
  accountId?: string;
  endpoint?: string;
  bucket?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  region: string;
  publicAssetDomain?: string;
  uploadExpirySeconds: number;
  maxUploadBytes: number;
}

export function validateStorageConfig(environment: NodeJS.ProcessEnv): StorageConfig {
  const accountId = environment.R2_ACCOUNT_ID?.trim();
  const endpoint = environment.R2_ENDPOINT?.trim();
  const bucket = environment.R2_BUCKET_NAME?.trim();
  const accessKeyId = environment.R2_ACCESS_KEY_ID?.trim();
  const secretAccessKey = environment.R2_SECRET_ACCESS_KEY?.trim();
  const publicAssetDomain = environment.R2_PUBLIC_ASSET_DOMAIN?.trim();
  const configured = [accountId, endpoint, bucket, accessKeyId, secretAccessKey]
    .filter((value) => value !== undefined);

  if (configured.length === 0) {
    return { enabled: false, region: environment.R2_REGION?.trim() || "auto", uploadExpirySeconds: 900, maxUploadBytes: 10 * 1024 * 1024 };
  }

  if (!bucket || (!accountId && !endpoint) || !accessKeyId || !secretAccessKey) {
    throw new Error(
      "R2_BUCKET_NAME, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY and R2_ACCOUNT_ID or R2_ENDPOINT must be configured together.",
    );
  }

  const resolvedEndpoint = endpoint || `https://${accountId}.r2.cloudflarestorage.com`;
  let parsedEndpoint: URL;
  try {
    parsedEndpoint = new URL(resolvedEndpoint);
  } catch {
    throw new Error("R2_ENDPOINT must be a valid HTTPS URL.");
  }
  if (parsedEndpoint.protocol !== "https:" || parsedEndpoint.username || parsedEndpoint.password) {
    throw new Error("R2_ENDPOINT must be an HTTPS endpoint without credentials.");
  }

  if (publicAssetDomain) {
    const domain = new URL(`https://${publicAssetDomain}`);
    if (domain.username || domain.password || domain.pathname !== "/" || domain.search || domain.hash) {
      throw new Error("R2_PUBLIC_ASSET_DOMAIN must be a hostname or HTTPS origin.");
    }
  }

  return {
    enabled: true,
    accountId,
    endpoint: parsedEndpoint.origin,
    bucket,
    accessKeyId,
    secretAccessKey,
    region: environment.R2_REGION?.trim() || "auto",
    publicAssetDomain,
    uploadExpirySeconds: 900,
    maxUploadBytes: 10 * 1024 * 1024,
  };
}

export const storageConfig = registerAs(
  "storage",
  (): StorageConfig => validateStorageConfig(process.env),
);
