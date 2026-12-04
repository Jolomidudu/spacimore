import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform } from "class-transformer";
import { IsEnum, IsInt, IsOptional, IsString, IsUUID, Matches, Max, MaxLength, Min, ValidateIf } from "class-validator";
import { EntityStatus } from "../../generated/prisma/client.js";

export class ListingPaginationDto {
  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  page = 1;

  @ApiPropertyOptional({ default: 20 })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;
}

export class CreateListingDto {
  @ApiProperty() @IsUUID() catalogProductId!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) titleOverride?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) shortDescription?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() description?: string;
}

export class UpdateListingDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) titleOverride?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) shortDescription?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() description?: string;
  @ApiPropertyOptional({ enum: EntityStatus }) @IsOptional() @IsEnum(EntityStatus) publicationStatus?: EntityStatus;
}

export class ListingModerationActionDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

export class CreateListingVariantDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() catalogVariantId?: string;
  @ApiProperty() @IsString() @Matches(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/) vendorSku!: string;
  @ApiProperty({ description: "Positive NGN base price in kobo" }) @IsString() @Matches(/^[1-9][0-9]*$/) basePriceKobo!: string;
  @ApiPropertyOptional({ description: "Positive NGN sale price in kobo" }) @IsOptional() @IsString() @Matches(/^[1-9][0-9]*$/) salePriceKobo?: string;
  @ApiPropertyOptional({ enum: EntityStatus }) @IsOptional() @IsEnum(EntityStatus) status?: EntityStatus;
}

export class UpdateListingVariantDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() catalogVariantId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Matches(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/) vendorSku?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Matches(/^[1-9][0-9]*$/) basePriceKobo?: string;
  @ApiPropertyOptional() @ValidateIf((_, value) => value !== null) @IsString() @Matches(/^[1-9][0-9]*$/) salePriceKobo?: string | null;
  @ApiPropertyOptional({ enum: EntityStatus }) @IsOptional() @IsEnum(EntityStatus) status?: EntityStatus;
}

export class AdminListingStatusDto {
  @ApiProperty({ enum: EntityStatus }) @IsEnum(EntityStatus) status!: EntityStatus;
}
