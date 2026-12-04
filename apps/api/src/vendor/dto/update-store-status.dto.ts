import { ApiProperty } from "@nestjs/swagger";
import { IsEnum, IsIn } from "class-validator";

export enum AdminStoreStatus {
  ACTIVE = "ACTIVE",
  INACTIVE = "INACTIVE",
  SUSPENDED = "SUSPENDED",
}
export enum VendorStoreStatus {
  ACTIVE = "ACTIVE",
  INACTIVE = "INACTIVE",
}

export class UpdateStoreStatusDto {
  @ApiProperty({ enum: ["ACTIVE", "INACTIVE", "SUSPENDED"] })
  @IsEnum(AdminStoreStatus)
  @IsIn(["ACTIVE", "INACTIVE", "SUSPENDED"])
  status!: AdminStoreStatus;
}

export class VendorUpdateStoreStatusDto {
  @ApiProperty({ enum: ["ACTIVE", "INACTIVE"] })
  @IsEnum(VendorStoreStatus)
  @IsIn(["ACTIVE", "INACTIVE"])
  status!: VendorStoreStatus;
}
