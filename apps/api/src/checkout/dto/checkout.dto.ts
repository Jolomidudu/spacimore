import { ApiProperty } from "@nestjs/swagger";
import { IsString, Matches, IsUUID } from "class-validator";

export class CreateCheckoutOrderDto {
  @ApiProperty({ format: "uuid" })
  @IsUUID()
  addressId!: string;

  @ApiProperty({ description: "Unique checkout retry key", minLength: 16, maxLength: 128 })
  @IsString()
  @Matches(/^[A-Za-z0-9._:-]{16,128}$/)
  idempotencyKey!: string;
}
