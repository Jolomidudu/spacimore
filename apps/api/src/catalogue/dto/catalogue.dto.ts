import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import { Transform, Type } from "class-transformer";
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  IsObject,
  IsArray,
  ValidateNested,
  IsUUID,
  IsNumber,
} from "class-validator";
import {
  AttributeDataType,
  AttributeStatus,
  BrandStatus,
  CategoryStatus,
  EntityStatus,
} from "../../generated/prisma/client.js";

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const CODE_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export class CataloguePaginationDto {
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

export class CreateCategoryDto {
  @ApiProperty() @IsString() @MaxLength(255) name!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Matches(SLUG_PATTERN) slug?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() description?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() parentId?: string;
  @ApiPropertyOptional({ enum: CategoryStatus }) @IsOptional() @IsEnum(CategoryStatus) status?: CategoryStatus;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isVisible?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() searchable?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) position?: number;
}

export class UpdateCategoryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Matches(SLUG_PATTERN) slug?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() description?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() parentId?: string | null;
  @ApiPropertyOptional({ enum: CategoryStatus }) @IsOptional() @IsEnum(CategoryStatus) status?: CategoryStatus;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isVisible?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() searchable?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) position?: number;
}

export class CreateBrandDto {
  @ApiProperty() @IsString() @MaxLength(255) name!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Matches(SLUG_PATTERN) slug?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() description?: string;
  @ApiPropertyOptional({ enum: BrandStatus }) @IsOptional() @IsEnum(BrandStatus) status?: BrandStatus;
}

export class UpdateBrandDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Matches(SLUG_PATTERN) slug?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() description?: string;
  @ApiPropertyOptional({ enum: BrandStatus }) @IsOptional() @IsEnum(BrandStatus) status?: BrandStatus;
}

export class CreateAttributeDto {
  @ApiProperty() @IsString() @Matches(CODE_PATTERN) @MaxLength(128) code!: string;
  @ApiProperty() @IsString() @MaxLength(255) name!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() description?: string;
  @ApiProperty({ enum: AttributeDataType }) @IsEnum(AttributeDataType) dataType!: AttributeDataType;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(32) unitCode?: string;
  @ApiPropertyOptional({ enum: AttributeStatus }) @IsOptional() @IsEnum(AttributeStatus) status?: AttributeStatus;
  @ApiPropertyOptional() @IsOptional() @IsObject() validationMetadata?: Record<string, unknown>;
}

export class UpdateAttributeDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() description?: string;
  @ApiPropertyOptional({ enum: AttributeDataType }) @IsOptional() @IsEnum(AttributeDataType) dataType?: AttributeDataType;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(32) unitCode?: string;
  @ApiPropertyOptional({ enum: AttributeStatus }) @IsOptional() @IsEnum(AttributeStatus) status?: AttributeStatus;
  @ApiPropertyOptional() @IsOptional() @IsObject() validationMetadata?: Record<string, unknown>;
}

export class CreateAttributeOptionDto {
  @ApiProperty() @IsString() @Matches(CODE_PATTERN) @MaxLength(128) code!: string;
  @ApiProperty() @IsString() @MaxLength(255) label!: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) position?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}

export class UpdateAttributeOptionDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) label?: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) position?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() @Matches(CODE_PATTERN) @MaxLength(128) code?: string;
}

export class ConfigureCategoryAttributeDto {
  @ApiProperty() @IsString() attributeId!: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() required?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() searchable?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() inherited?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) position?: number;
}

export class CreateVariationDto {
  @ApiProperty() @IsString() @Matches(CODE_PATTERN) @MaxLength(128) code!: string;
  @ApiProperty() @IsString() @MaxLength(255) name!: string;
  @ApiPropertyOptional({ enum: AttributeStatus }) @IsOptional() @IsEnum(AttributeStatus) status?: AttributeStatus;
}

export class UpdateVariationDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) name?: string;
  @ApiPropertyOptional({ enum: AttributeStatus }) @IsOptional() @IsEnum(AttributeStatus) status?: AttributeStatus;
}

export class CreateVariationOptionDto {
  @ApiProperty() @IsString() @Matches(CODE_PATTERN) @MaxLength(128) code!: string;
  @ApiProperty() @IsString() @MaxLength(255) label!: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) position?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}

export class UpdateVariationOptionDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @Matches(CODE_PATTERN) @MaxLength(128) code?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) label?: string;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) position?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}

export class ConfigureCategoryVariationDto {
  @ApiProperty() @IsString() variationId!: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() required?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsInt() @Min(0) position?: number;
}

export class ProductAttributeInputDto {
  @ApiProperty() @IsUUID() attributeId!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() textValue?: string;
  @ApiPropertyOptional() @IsOptional() @Transform(({ value }) => value === null || value === undefined ? value : Number(value)) @IsNumber() numberValue?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() booleanValue?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsUUID() optionId?: string;
  @ApiPropertyOptional({ type: [String] }) @IsOptional() @IsArray() @IsUUID("4", { each: true }) optionIds?: string[];
}

export class CreateCatalogProductDto {
  @ApiProperty() @IsString() @MaxLength(255) name!: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Matches(SLUG_PATTERN) slug?: string;
  @ApiProperty() @IsUUID() categoryId!: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() brandId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() shortDescription?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() description?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isSearchable?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(14) gtin?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(128) mpn?: string;
  @ApiPropertyOptional({ type: [ProductAttributeInputDto] }) @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => ProductAttributeInputDto) attributes?: ProductAttributeInputDto[];
}

export class UpdateCatalogProductDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(255) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Matches(SLUG_PATTERN) slug?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() categoryId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() brandId?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() shortDescription?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() description?: string;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isSearchable?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(14) gtin?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(128) mpn?: string;
  @ApiPropertyOptional({ type: [ProductAttributeInputDto] }) @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => ProductAttributeInputDto) attributes?: ProductAttributeInputDto[];
}

export class ModerationActionDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) reason?: string;
}

export class ProductVariantOptionInputDto {
  @ApiProperty() @IsUUID() variationId!: string;
  @ApiProperty() @IsUUID() optionId!: string;
}

export class CreateCatalogProductVariantDto {
  @ApiProperty({ type: [ProductVariantOptionInputDto] }) @IsArray() @ValidateNested({ each: true }) @Type(() => ProductVariantOptionInputDto) options!: ProductVariantOptionInputDto[];
  @ApiPropertyOptional({ enum: EntityStatus }) @IsOptional() @IsEnum(EntityStatus) status?: EntityStatus;
}

export class UpdateCatalogProductVariantDto {
  @ApiPropertyOptional({ type: [ProductVariantOptionInputDto] }) @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => ProductVariantOptionInputDto) options?: ProductVariantOptionInputDto[];
  @ApiPropertyOptional({ enum: EntityStatus }) @IsOptional() @IsEnum(EntityStatus) status?: EntityStatus;
}
