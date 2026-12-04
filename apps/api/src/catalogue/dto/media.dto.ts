import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { IsArray, IsBoolean, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from "class-validator";

export const SUPPORTED_IMAGE_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;

export class InitializeMediaUploadDto {
  @ApiProperty({ enum: SUPPORTED_IMAGE_MIME_TYPES }) @IsString() contentType!: "image/jpeg" | "image/png" | "image/webp";
  @ApiProperty() @IsInt() @Min(1) @Max(10 * 1024 * 1024) byteSize!: number;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) altText?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() variantId?: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) position?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isPrimary?: boolean;
}

export class FinalizeMediaUploadDto {
  @ApiProperty() @IsString() @MaxLength(1024) objectKey!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) altText?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() variantId?: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) position?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isPrimary?: boolean;
}

export class ReorderMediaDto {
  @ApiProperty({ type: [String] }) @IsArray() @IsUUID("4", { each: true }) mediaIds!: string[];
}
