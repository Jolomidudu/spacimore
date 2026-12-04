import { IsString, MaxLength } from "class-validator";

export class CreateVendorSettlementDto {
  @IsString()
  @MaxLength(128)
  idempotencyKey!: string;
}

export class RejectVendorSettlementDto {
  @IsString()
  @MaxLength(2000)
  reason!: string;
}

export class RegisterPayoutDestinationDto {
  @IsString()
  @MaxLength(32)
  bankCode!: string;

  @IsString()
  @MaxLength(160)
  bankName!: string;

  @IsString()
  @MaxLength(10)
  accountNumber!: string;

  @IsString()
  @MaxLength(255)
  accountName!: string;
}
