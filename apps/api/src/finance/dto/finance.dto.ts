import { IsIn, IsInt, IsOptional, IsString, IsUUID, Max, MaxLength, Min } from "class-validator";

export class CreateRefundDto {
  @IsUUID()
  paymentAttemptId!: string;

  @IsUUID()
  orderId!: string;

  @IsOptional()
  @IsUUID()
  suborderId?: string;

  @IsOptional()
  @IsUUID()
  orderItemId?: string;

  @IsInt()
  @Min(1)
  @Max(Number.MAX_SAFE_INTEGER)
  amountKobo!: number;

  @IsString()
  @MaxLength(128)
  reasonCode!: string;

  @IsString()
  @MaxLength(2000)
  reason!: string;

  @IsString()
  @MaxLength(64)
  idempotencyKey!: string;
}

export class ReviewRefundDto {
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;
}

export class RejectRefundDto {
  @IsString()
  @MaxLength(2000)
  reason!: string;
}

export class ResolveDiscrepancyDto {
  @IsIn(["RESOLVED", "IGNORED"])
  status!: "RESOLVED" | "IGNORED";

  @IsString()
  @MaxLength(2000)
  resolutionNotes!: string;
}
