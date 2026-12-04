import { ApiPropertyOptional } from "@nestjs/swagger";
import { Transform, Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from "class-validator";
import { CataloguePaginationDto } from "./catalogue.dto.js";

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export class ProductDiscoveryQueryDto {
  @ApiPropertyOptional({ default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10_000)
  page = 1;

  @ApiPropertyOptional({ default: 20, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;

  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @Transform(({ value }) => typeof value === "string" ? value.trim() : value)
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @Transform(({ value }) => typeof value === "string" ? value.trim() : value)
  @IsString()
  @MaxLength(100)
  q?: string;

  @ApiPropertyOptional({ pattern: SLUG_PATTERN.source })
  @IsOptional()
  @IsString()
  @Matches(SLUG_PATTERN)
  category?: string;

  @ApiPropertyOptional({ pattern: SLUG_PATTERN.source })
  @IsOptional()
  @IsString()
  @Matches(SLUG_PATTERN)
  brand?: string;

  @ApiPropertyOptional({ description: "Minimum offer price in integer NGN kobo." })
  @IsOptional()
  @IsString()
  @MaxLength(19)
  @Matches(/^\d+$/)
  minPriceKobo?: string;

  @ApiPropertyOptional({ description: "Maximum offer price in integer NGN kobo." })
  @IsOptional()
  @IsString()
  @MaxLength(19)
  @Matches(/^\d+$/)
  maxPriceKobo?: string;

  @ApiPropertyOptional({ enum: ["IN_STOCK", "OUT_OF_STOCK"] })
  @IsOptional()
  @IsIn(["IN_STOCK", "OUT_OF_STOCK"])
  availability?: "IN_STOCK" | "OUT_OF_STOCK";

  @ApiPropertyOptional({
    description: "Repeat as attribute=code=value; up to ten searchable attributes.",
    isArray: true,
  })
  @IsOptional()
  @Transform(({ value }) => value === undefined ? undefined : Array.isArray(value) ? value : [value])
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(200, { each: true })
  attribute?: string[];

  @ApiPropertyOptional({
    enum: ["newest", "oldest", "name_asc", "name_desc", "price_asc", "price_desc"],
    default: "newest",
  })
  @IsOptional()
  @IsIn(["newest", "oldest", "name_asc", "name_desc", "price_asc", "price_desc"])
  sort = "newest";

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @Transform(({ value }) => value === "true" ? true : value === "false" ? false : value)
  @IsBoolean()
  includeDescendants = true;
}

export class PublicBrandQueryDto extends CataloguePaginationDto {
  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @Transform(({ value }) => typeof value === "string" ? value.trim() : value)
  @IsString()
  @MaxLength(100)
  search?: string;
}
