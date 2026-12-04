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
import { AuthenticatedPrincipalGuard, type AuthenticatedPrincipal } from "../identity/security/authenticated-principal.guard.js";
import { PermissionGuard } from "../identity/security/permission.guard.js";
import { RequirePermission } from "../identity/security/permission.decorator.js";
import { RequestUser } from "../identity/security/request-user.decorator.js";
import { FinanceService } from "./finance.service.js";
import {
  CreateRefundDto,
  RejectRefundDto,
  ResolveDiscrepancyDto,
  ReviewRefundDto,
} from "./dto/finance.dto.js";
import { VendorSettlementService } from "./vendor-settlement.service.js";
import {
  CreateVendorSettlementDto,
  RejectVendorSettlementDto,
} from "./finance-settlement.dto.js";

@ApiTags("finance")
@ApiBearerAuth()
@UseGuards(AccessAuthGuard, AuthenticatedPrincipalGuard, PermissionGuard)
@Controller("admin/finance")
export class FinanceController {
  constructor(
    private readonly finance: FinanceService,
    private readonly settlements: VendorSettlementService,
  ) {}

  @Get("dashboard")
  @RequirePermission("FINANCE_VIEW")
  dashboard() {
    return this.finance.dashboard();
  }

  @Get("refunds")
  @RequirePermission("FINANCE_VIEW")
  listRefunds(
    @Query("page", new ParseIntPipe({ optional: true })) page = 1,
    @Query("pageSize", new ParseIntPipe({ optional: true })) pageSize = 20,
    @Query("status") status?: string,
    @Query("orderId") orderId?: string,
    @Query("suborderId") suborderId?: string,
    @Query("search") search?: string,
  ) {
    return this.finance.listRefunds({ page, pageSize, status, orderId, suborderId, search });
  }

  @Get("refunds/:refundId")
  @RequirePermission("FINANCE_VIEW")
  refundDetail(@Param("refundId") refundId: string) {
    return this.finance.refundDetail(refundId);
  }

  @Post("refunds")
  @RequirePermission("REFUND_REQUEST")
  createRefund(@RequestUser() user: AuthenticatedPrincipal, @Body() dto: CreateRefundDto) {
    return this.finance.createRefund(user.id, dto);
  }

  @Post("refunds/:refundId/review")
  @RequirePermission("REFUND_REVIEW")
  reviewRefund(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("refundId") refundId: string,
    @Body() dto: ReviewRefundDto,
  ) {
    void dto;
    return this.finance.reviewRefund(refundId, user.id);
  }

  @Post("refunds/:refundId/approve")
  @RequirePermission("REFUND_APPROVE")
  approveRefund(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("refundId") refundId: string,
  ) {
    return this.finance.approveRefund(refundId, user.id);
  }

  @Post("refunds/:refundId/reject")
  @RequirePermission("REFUND_REVIEW")
  rejectRefund(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("refundId") refundId: string,
    @Body() dto: RejectRefundDto,
  ) {
    return this.finance.rejectRefund(refundId, user.id, dto.reason);
  }

  @Post("refunds/:refundId/process")
  @RequirePermission("REFUND_PROCESS")
  processRefund(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("refundId") refundId: string,
  ) {
    return this.finance.processRefund(refundId, user.id);
  }

  @Post("refunds/:refundId/cancel")
  @RequirePermission("REFUND_REQUEST")
  cancelRefund(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("refundId") refundId: string,
    @Body() dto: RejectRefundDto,
  ) {
    return this.finance.cancelRefund(refundId, user.id, dto.reason);
  }

  @Get("reconciliation/runs")
  @RequirePermission("FINANCE_VIEW")
  reconciliationRuns(
    @Query("page", new ParseIntPipe({ optional: true })) page = 1,
    @Query("pageSize", new ParseIntPipe({ optional: true })) pageSize = 20,
  ) {
    return this.finance.reconciliationRuns(page, pageSize);
  }

  @Get("reconciliation/runs/:runId")
  @RequirePermission("FINANCE_VIEW")
  reconciliationRunDetail(@Param("runId") runId: string) {
    return this.finance.reconciliationRunDetail(runId);
  }

  @Post("reconciliation/run")
  @RequirePermission("RECONCILIATION_MANAGE")
  runReconciliation(@RequestUser() user: AuthenticatedPrincipal) {
    return this.finance.runReconciliation(user.id);
  }

  @Get("reconciliation/discrepancies")
  @RequirePermission("FINANCE_VIEW")
  discrepancies(
    @Query("page", new ParseIntPipe({ optional: true })) page = 1,
    @Query("pageSize", new ParseIntPipe({ optional: true })) pageSize = 20,
    @Query("status") status?: string,
  ) {
    return this.finance.discrepancies({ page, pageSize, status });
  }

  @Get("reconciliation/discrepancies/:discrepancyId")
  @RequirePermission("FINANCE_VIEW")
  discrepancyDetail(@Param("discrepancyId") discrepancyId: string) {
    return this.finance.discrepancyDetail(discrepancyId);
  }

  @Post("reconciliation/discrepancies/:discrepancyId/resolve")
  @RequirePermission("RECONCILIATION_MANAGE")
  resolveDiscrepancy(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("discrepancyId") discrepancyId: string,
    @Body() dto: ResolveDiscrepancyDto,
  ) {
    return this.finance.resolveDiscrepancy(discrepancyId, user.id, dto.status, dto.resolutionNotes);
  }

  @Get("settlements/dashboard")
  @RequirePermission("SETTLEMENT_VIEW")
  settlementDashboard() {
    return this.settlements.dashboard();
  }

  @Get("settlements")
  @RequirePermission("SETTLEMENT_VIEW")
  listSettlements(
    @Query("page", new ParseIntPipe({ optional: true })) page = 1,
    @Query("pageSize", new ParseIntPipe({ optional: true })) pageSize = 20,
  ) {
    return this.settlements["listSettlements"]({ page, pageSize });
  }

  @Get("settlements/:settlementId")
  @RequirePermission("SETTLEMENT_VIEW")
  settlementDetail(@Param("settlementId") settlementId: string) {
    return this.settlements["settlementDetail"](settlementId);
  }

  @Post("settlements")
  @RequirePermission("SETTLEMENT_MANAGE")
  createSettlement(
    @RequestUser() user: AuthenticatedPrincipal,
    @Query("storeId") storeId: string,
    @Body() dto: CreateVendorSettlementDto,
  ) {
    return this.settlements.createSettlement(user.id, storeId, dto.idempotencyKey);
  }

  @Post("settlements/:settlementId/approve")
  @RequirePermission("SETTLEMENT_MANAGE")
  approveSettlement(@RequestUser() user: AuthenticatedPrincipal, @Param("settlementId") settlementId: string) {
    return this.settlements.approveSettlement(user.id, settlementId);
  }

  @Post("settlements/:settlementId/reject")
  @RequirePermission("SETTLEMENT_MANAGE")
  rejectSettlement(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("settlementId") settlementId: string,
    @Body() dto: RejectVendorSettlementDto,
  ) {
    return this.settlements.rejectSettlement(user.id, settlementId, dto.reason);
  }

  @Post("settlements/:settlementId/cancel")
  @RequirePermission("SETTLEMENT_MANAGE")
  cancelSettlement(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("settlementId") settlementId: string,
    @Body() dto: RejectVendorSettlementDto,
  ) {
    return this.settlements.cancelSettlement(user.id, settlementId, dto.reason);
  }

  @Post("settlements/:settlementId/process")
  @RequirePermission("PAYOUT_MANAGE")
  processSettlement(@RequestUser() user: AuthenticatedPrincipal, @Param("settlementId") settlementId: string) {
    return this.settlements.processSettlement(user.id, settlementId);
  }

  @Get("payouts")
  @RequirePermission("PAYOUT_MANAGE")
  listPayouts(
    @Query("page", new ParseIntPipe({ optional: true })) page = 1,
    @Query("pageSize", new ParseIntPipe({ optional: true })) pageSize = 20,
  ) {
    return this.settlements["listPayouts"]({ page, pageSize });
  }

  @Post("payouts/:payoutId/reconcile")
  @RequirePermission("PAYOUT_MANAGE")
  reconcilePayout(@RequestUser() user: AuthenticatedPrincipal, @Param("payoutId") payoutId: string) {
    return this.settlements.reconcilePayout(user.id, payoutId);
  }

  @Post("payout-destinations/:destinationId/verify")
  @RequirePermission("PAYOUT_MANAGE")
  verifyPayoutDestination(
    @RequestUser() user: AuthenticatedPrincipal,
    @Param("destinationId") destinationId: string,
  ) {
    return this.settlements.verifyPayoutDestination(user.id, destinationId);
  }
}
