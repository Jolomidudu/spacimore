import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Post,
  Query,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { AccessAuthGuard } from "../identity/security/access-auth.guard.js";
import {
  AuthenticatedPrincipalGuard,
  type AuthenticatedPrincipal,
} from "../identity/security/authenticated-principal.guard.js";
import { RequestUser } from "../identity/security/request-user.decorator.js";
import { VendorSettlementService } from "./vendor-settlement.service.js";
import { RegisterPayoutDestinationDto } from "./finance-settlement.dto.js";

@ApiTags("vendor-finance")
@ApiBearerAuth()
@UseGuards(AccessAuthGuard, AuthenticatedPrincipalGuard)
@Controller("vendors/stores")
export class VendorFinanceController {
  constructor(private readonly settlements: VendorSettlementService) {}

  @Get(":storeId/finance/summary")
  summary(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
  ) {
    return this.settlements.vendorSummary(user.id, storeId);
  }

  @Get(":storeId/finance/ledger")
  ledger(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
    @Query("page", new ParseIntPipe({ optional: true })) page = 1,
    @Query("pageSize", new ParseIntPipe({ optional: true })) pageSize = 20,
  ) {
    return this.settlements.vendorLedger(user.id, storeId, page, pageSize);
  }

  @Get(":storeId/finance/settlements")
  listSettlements(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
    @Query("page", new ParseIntPipe({ optional: true })) page = 1,
    @Query("pageSize", new ParseIntPipe({ optional: true })) pageSize = 20,
  ) {
    return this.settlements.vendorSettlements(user.id, storeId, page, pageSize);
  }

  @Get(":storeId/finance/settlements/:settlementId")
  settlement(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
    @Param("settlementId") settlementId: string,
  ) {
    return this.settlements.vendorSettlement(user.id, storeId, settlementId);
  }

  @Get(":storeId/finance/payouts")
  payouts(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
    @Query("page", new ParseIntPipe({ optional: true })) page = 1,
    @Query("pageSize", new ParseIntPipe({ optional: true })) pageSize = 20,
  ) {
    return this.settlements.vendorPayouts(user.id, storeId, page, pageSize);
  }

  @Get(":storeId/finance/payouts/:payoutId")
  payout(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
    @Param("payoutId") payoutId: string,
  ) {
    return this.settlements.vendorPayout(user.id, storeId, payoutId);
  }

  @Post(":storeId/finance/payout-destinations")
  registerPayoutDestination(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("storeId") storeId: string,
    @Body() dto: RegisterPayoutDestinationDto,
  ) {
    return this.settlements.registerPayoutDestination(user.id, storeId, dto);
  }
}
