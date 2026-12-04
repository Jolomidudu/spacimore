import { BadGatewayException, Injectable, ServiceUnavailableException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { DeleteObjectCommand, HeadObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { StorageConfig } from "./storage.config.js";

export interface StorageObjectMetadata {
  contentType?: string;
  byteSize?: number;
  checksum?: string;
}

@Injectable()
export class R2StorageService {
  private readonly client?: S3Client;
  private readonly config: StorageConfig;

  constructor(configService: ConfigService) {
    this.config = configService.getOrThrow<StorageConfig>("storage");
    if (!this.config.enabled) return;
    this.client = new S3Client({
      region: this.config.region,
      endpoint: this.config.endpoint,
      forcePathStyle: true,
      credentials: {
        accessKeyId: this.config.accessKeyId!,
        secretAccessKey: this.config.secretAccessKey!,
      },
    });
  }

  isEnabled(): boolean {
    return this.config.enabled;
  }

  getMaxUploadBytes(): number {
    return this.config.maxUploadBytes;
  }

  getUploadExpirySeconds(): number {
    return this.config.uploadExpirySeconds;
  }

  getPublicUrl(objectKey: string): string | null {
    if (!this.config.publicAssetDomain) return null;
    const encodedKey = objectKey.split("/").map(encodeURIComponent).join("/");
    const domain = this.config.publicAssetDomain.replace(/^https?:\/\//, "").replace(/\/+$/, "");
    return `https://${domain}/${encodedKey}`;
  }

  async createPresignedUploadUrl(objectKey: string, contentType: string): Promise<{ uploadUrl: string; expiresIn: number }> {
    if (!this.client || !this.config.bucket) {
      throw new ServiceUnavailableException("R2 storage is not configured.");
    }
    try {
      const { PutObjectCommand } = await import("@aws-sdk/client-s3");
      const expiresIn = this.config.uploadExpirySeconds;
      const uploadUrl = await getSignedUrl(
        this.client,
        new PutObjectCommand({
          Bucket: this.config.bucket,
          Key: objectKey,
          ContentType: contentType,
        }),
        { expiresIn },
      );
      return { uploadUrl, expiresIn };
    } catch {
      throw new BadGatewayException("Could not generate the upload URL.");
    }
  }

  async inspectObject(objectKey: string): Promise<StorageObjectMetadata | null> {
    if (!this.client || !this.config.bucket) {
      throw new ServiceUnavailableException("R2 storage is not configured.");
    }
    try {
      const result = await this.client.send(new HeadObjectCommand({
        Bucket: this.config.bucket,
        Key: objectKey,
      }));
      return {
        contentType: result.ContentType,
        byteSize: result.ContentLength,
        checksum: result.ChecksumSHA256,
      };
    } catch (error) {
      if (error && typeof error === "object" && "$metadata" in error) {
        const metadata = (error as { $metadata?: { httpStatusCode?: number } }).$metadata;
        if (metadata?.httpStatusCode === 404) return null;
      }
      throw new BadGatewayException("Could not verify the uploaded object.");
    }
  }

  async deleteObject(objectKey: string): Promise<void> {
    if (!this.client || !this.config.bucket) {
      throw new ServiceUnavailableException("R2 storage is not configured.");
    }
    try {
      await this.client.send(new DeleteObjectCommand({
        Bucket: this.config.bucket,
        Key: objectKey,
      }));
    } catch {
      throw new BadGatewayException("Could not delete the stored object; media metadata was retained.");
    }
  }
}
