import { ApiProperty } from "@nestjs/swagger";
import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsUUID,
  Max,
  Min,
  ValidateNested,
} from "class-validator";

export const MAX_CART_QUANTITY = 1000;

export class AddCartItemDto {
  @ApiProperty({ format: "uuid" })
  @IsUUID()
  listingVariantId!: string;

  @ApiProperty({ minimum: 1, maximum: MAX_CART_QUANTITY })
  @IsInt()
  @Min(1)
  @Max(MAX_CART_QUANTITY)
  quantity!: number;
}

export class UpdateCartItemDto {
  @ApiProperty({ minimum: 1, maximum: MAX_CART_QUANTITY })
  @IsInt()
  @Min(1)
  @Max(MAX_CART_QUANTITY)
  quantity!: number;
}

export class SyncCartItemDto {
  @ApiProperty({ format: "uuid" })
  @IsUUID()
  listingVariantId!: string;

  @ApiProperty({ minimum: 1, maximum: MAX_CART_QUANTITY })
  @IsInt()
  @Min(1)
  @Max(MAX_CART_QUANTITY)
  quantity!: number;
}

export class SyncCartDto {
  @ApiProperty({ type: [SyncCartItemDto] })
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => SyncCartItemDto)
  items!: SyncCartItemDto[];
}

export class ValidateGuestCartDto {
  @ApiProperty({ type: [SyncCartItemDto] })
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => SyncCartItemDto)
  items!: SyncCartItemDto[];
}
