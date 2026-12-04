import { ApiProperty } from "@nestjs/swagger";
import { IsEnum, IsUUID } from "class-validator";
import { StoreMembershipRole } from "../../generated/prisma/client.js";

export class AddStoreMembershipDto {
  @ApiProperty()
  @IsUUID()
  userId!: string;

  @ApiProperty({ enum: ["MANAGER", "MEMBER"] })
  @IsEnum(StoreMembershipRole)
  role!: StoreMembershipRole;
}
