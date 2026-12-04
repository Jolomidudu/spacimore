import { ApiProperty, ApiPropertyOptional } from "@nestjs/swagger";
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEmail,
  IsEnum,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateIf,
} from "class-validator";
import { VendorType } from "../../generated/prisma/client.js";

export class SubmitVendorApplicationDto {
  @ApiProperty({ enum: VendorType })
  @IsEnum(VendorType)
  vendorType!: VendorType;

  @ApiProperty()
  @IsString()
  @MinLength(2)
  @MaxLength(255)
  displayName!: string;

  @ApiProperty()
  @IsString()
  @MinLength(7)
  @MaxLength(32)
  contactPhone!: string;

  @ApiProperty()
  @IsString()
  @MinLength(20)
  @MaxLength(5000)
  businessDescription!: string;

  @ApiProperty()
  @IsString()
  @MinLength(2)
  @MaxLength(255)
  proposedStoreName!: string;

  @ApiProperty()
  @IsString()
  @MinLength(5)
  @MaxLength(5000)
  businessAddress!: string;

  @ApiProperty()
  @IsString()
  @MinLength(2)
  @MaxLength(255)
  operatingLocation!: string;

  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @IsString({ each: true })
  productCategories!: string[];

  @ApiPropertyOptional()
  @ValidateIf((value) => value.vendorType === VendorType.REGISTERED_BUSINESS)
  @IsString()
  @MinLength(2)
  @MaxLength(255)
  legalName?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(100)
  registrationNumber?: string;

  @ApiPropertyOptional()
  @ValidateIf((value) => value.vendorType === VendorType.REGISTERED_BUSINESS)
  @IsString()
  @MinLength(2)
  @MaxLength(255)
  contactPerson?: string;

  @ApiPropertyOptional()
  @ValidateIf((value) => value.vendorType === VendorType.REGISTERED_BUSINESS)
  @IsOptional()
  @IsEmail()
  @MaxLength(320)
  businessEmail?: string;
}
