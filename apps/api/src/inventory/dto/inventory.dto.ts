import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import {
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MinLength,
  Max,
  MaxLength,
  Min,
} from "class-validator";
import { InventoryMovementType } from "../../generated/prisma/client.js";
import { PaginationDto } from "../../vendor/dto/pagination.dto.js";

const MAX_QUANTITY = 2_147_483_647;

export enum InventoryStockStatus {
  IN_STOCK = "IN_STOCK",
  LOW_STOCK = "LOW_STOCK",
  OUT_OF_STOCK = "OUT_OF_STOCK",
}

export enum InventoryAdjustmentType {
  INCREASE = "INCREASE",
  DECREASE = "DECREASE",
  SET = "SET",
}

export class InventoryListQueryDto extends PaginationDto {
  @ApiPropertyOptional({ enum: InventoryStockStatus })
  @IsOptional()
  @IsEnum(InventoryStockStatus)
  stockStatus?: InventoryStockStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  listingId?: string;

  @ApiPropertyOptional({ maxLength: 120 })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;
}

export class AdminInventoryListQueryDto extends InventoryListQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  storeId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  vendorId?: string;
}

export class InventoryMovementQueryDto extends PaginationDto {
  @ApiPropertyOptional({ enum: InventoryMovementType })
  @IsOptional()
  @IsEnum(InventoryMovementType)
  movementType?: InventoryMovementType;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  listingVariantId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  locationId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  referenceId?: string;

  @ApiPropertyOptional({ format: "date-time" })
  @IsOptional()
  @IsDateString()
  from?: string;

  @ApiPropertyOptional({ format: "date-time" })
  @IsOptional()
  @IsDateString()
  to?: string;

  @ApiPropertyOptional({ maxLength: 120 })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  storeId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  vendorId?: string;
}

export class CreateInventoryLocationDto {
  @ApiProperty({ maxLength: 255 })
  @IsString()
  @MinLength(1)
  @Matches(/\S/)
  @MaxLength(255)
  name!: string;
}

export class UpdateInventoryLocationDto {
  @ApiProperty({ maxLength: 255 })
  @IsString()
  @MinLength(1)
  @Matches(/\S/)
  @MaxLength(255)
  name!: string;
}

export class InitializeStockDto {
  @ApiProperty({ minimum: 0, maximum: MAX_QUANTITY })
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(0)
  @Max(MAX_QUANTITY)
  quantity!: number;

  @ApiProperty({ maxLength: 255 })
  @IsString()
  @MinLength(1)
  @Matches(/\S/)
  @MaxLength(255)
  reason!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  referenceId?: string;

  @ApiPropertyOptional({ maxLength: 128 })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9._:-]{1,128}$/)
  idempotencyKey?: string;
}

export class AdjustStockDto {
  @ApiProperty({ enum: InventoryAdjustmentType })
  @IsEnum(InventoryAdjustmentType)
  adjustmentType!: InventoryAdjustmentType;

  @ApiProperty({ minimum: 0, maximum: MAX_QUANTITY })
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(0)
  @Max(MAX_QUANTITY)
  quantity!: number;

  @ApiProperty({ maxLength: 255 })
  @IsString()
  @MinLength(1)
  @Matches(/\S/)
  @MaxLength(255)
  reason!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  referenceId?: string;

  @ApiPropertyOptional({ maxLength: 128 })
  @IsOptional()
  @IsString()
  @Matches(/^[A-Za-z0-9._:-]{1,128}$/)
  idempotencyKey?: string;
}

export class UpdateLowStockThresholdDto {
  @ApiProperty({ minimum: 0, maximum: MAX_QUANTITY })
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(0)
  @Max(MAX_QUANTITY)
  lowStockThreshold!: number;
}
