import { ApiProperty } from "@nestjs/swagger";
import { IsEnum, IsIn } from "class-validator";

export enum AdminVendorStatus {
  APPROVED = "APPROVED",
  SUSPENDED = "SUSPENDED",
  REJECTED = "REJECTED",
}

export class UpdateVendorStatusDto {
  @ApiProperty({ enum: ["APPROVED", "SUSPENDED", "REJECTED"] })
  @IsEnum(AdminVendorStatus)
  @IsIn(["APPROVED", "SUSPENDED", "REJECTED"])
  status!: AdminVendorStatus;
}
