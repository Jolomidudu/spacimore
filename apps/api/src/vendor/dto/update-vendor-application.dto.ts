import { PartialType } from "@nestjs/swagger";
import { SubmitVendorApplicationDto } from "./submit-vendor-application.dto.js";

export class UpdateVendorApplicationDto extends PartialType(
  SubmitVendorApplicationDto,
) {}
