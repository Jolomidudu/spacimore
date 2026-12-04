import { IsOptional, IsString, IsUUID, MaxLength, IsDateString } from "class-validator";

export class SchedulePickupDto {
  @IsDateString()
  pickupScheduledAt!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  @IsOptional()
  @IsUUID()
  pickupPersonnelUserId?: string;
}

export class PickupResultDto {
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  reason?: string;
}

export class AssignmentDto {
  @IsOptional()
  @IsUUID()
  assignedToUserId?: string;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  logisticsProviderName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  trackingReference?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  reason?: string;
}

export class DeliveryStatusDto {
  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  trackingReference?: string;
}

export class CompleteDeliveryDto {
  @IsOptional()
  @IsString()
  @MaxLength(150)
  recipientName?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  deliveryConfirmationReference?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1024)
  proofOfDeliveryObjectKey?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  reason?: string;
}

export class FailDeliveryDto {
  @IsString()
  @MaxLength(128)
  reason!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  notes?: string;

  @IsOptional()
  @IsDateString()
  reattemptAt?: string;
}

export class ExceptionDto {
  @IsString()
  @MaxLength(2000)
  note!: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  trackingReference?: string;

  @IsOptional()
  @IsUUID()
  followUpUserId?: string;
}
