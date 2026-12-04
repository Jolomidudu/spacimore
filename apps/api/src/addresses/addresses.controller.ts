import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import {
  AccessAuthGuard,
} from "../identity/security/access-auth.guard.js";
import {
  AuthenticatedPrincipalGuard,
  type AuthenticatedPrincipal,
} from "../identity/security/authenticated-principal.guard.js";
import { RequestUser } from "../identity/security/request-user.decorator.js";
import { AddressesService } from "./addresses.service.js";
import { CreateAddressDto, UpdateAddressDto } from "./dto/address.dto.js";

@ApiTags("addresses")
@ApiBearerAuth()
@UseGuards(AccessAuthGuard, AuthenticatedPrincipalGuard)
@Controller("addresses")
export class AddressesController {
  constructor(private readonly addresses: AddressesService) {}

  @Get()
  list(@RequestUser() user: AuthenticatedPrincipal) {
    return this.addresses.list(user.id);
  }

  @Get(":id")
  get(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("id", ParseUUIDPipe) addressId: string,
  ) {
    return this.addresses.get(user.id, addressId);
  }

  @Post()
  create(
    @RequestUser() user: AuthenticatedPrincipal,
    @Body() dto: CreateAddressDto,
  ) {
    return this.addresses.create(user.id, dto);
  }

  @Patch(":id")
  update(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("id", ParseUUIDPipe) addressId: string,
    @Body() dto: UpdateAddressDto,
  ) {
    return this.addresses.update(user.id, addressId, dto);
  }

  @Delete(":id")
  delete(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("id", ParseUUIDPipe) addressId: string,
  ) {
    return this.addresses.delete(user.id, addressId);
  }

  @Patch(":id/default")
  setDefault(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("id", ParseUUIDPipe) addressId: string,
  ) {
    return this.addresses.setDefault(user.id, addressId);
  }
}
