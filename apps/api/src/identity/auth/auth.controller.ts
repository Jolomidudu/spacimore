import {
  Body,
  Controller,
  Req,
  Res,
  HttpCode,
  HttpStatus,
  Post,
  Get,
  UnauthorizedException,
} from "@nestjs/common";
import type { Request, Response } from "express";
import {
  ApiAcceptedResponse,
  ApiBadRequestResponse,
  ApiOkResponse,
  ApiServiceUnavailableResponse,
  ApiTags,
} from "@nestjs/swagger";
import { AuthService } from "./auth.service.js";
import { RegisterDto } from "./dto/register.dto.js";
import { ResendVerificationDto } from "./dto/resend-verification.dto.js";
import { VerifyEmailDto } from "./dto/verify-email.dto.js";
import { LoginDto } from "./dto/login.dto.js";
import { RefreshDto } from "./dto/refresh.dto.js";
import { PublicRoute } from "../security/public-route.decorator.js";
import { AccessAuthGuard } from "../security/access-auth.guard.js";
import { TrustedOriginGuard } from "../security/trusted-origin.guard.js";
import { AuthenticatedPrincipalGuard } from "../security/authenticated-principal.guard.js";
import { RequestUser } from "../security/request-user.decorator.js";
import type { AuthenticatedPrincipal } from "../security/authenticated-principal.guard.js";
import { UseGuards } from "@nestjs/common";

@ApiTags("auth")
@Controller("auth")
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post("register")
  @PublicRoute()
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiAcceptedResponse({ description: "Generic registration acknowledgement." })
  @ApiBadRequestResponse({ description: "Input validation failed." })
  @ApiServiceUnavailableResponse({ description: "Email delivery is unavailable." })
  async register(@Body() body: RegisterDto): Promise<{ message: string }> {
    await this.authService.register(body.email, body.password);
    return {
      message:
        "Request received. If registration can be completed and email delivery succeeds, verification instructions will arrive by email.",
    };
  }

  @Post("verify-email")
  @PublicRoute()
  @HttpCode(HttpStatus.OK)
  @ApiOkResponse({ description: "Email address verified." })
  @ApiBadRequestResponse({ description: "Token is invalid or expired." })
  async verifyEmail(
    @Body() body: VerifyEmailDto,
  ): Promise<{ message: string }> {
    await this.authService.verifyEmail(body.token);
    return { message: "Email verified." };
  }

  @Post("resend-verification")
  @PublicRoute()
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiAcceptedResponse({
    description: "Generic verification email request acknowledgement.",
  })
  @ApiBadRequestResponse({ description: "Input validation failed." })
  @ApiServiceUnavailableResponse({ description: "Email delivery is unavailable." })
  async resendVerification(
    @Body() body: ResendVerificationDto,
  ): Promise<{ message: string }> {
    await this.authService.resendVerification(body.email);
    return {
      message:
        "Request received. If an eligible account exists and email delivery succeeds, verification instructions will arrive by email.",
    };
  }

  @Post("login")
  @PublicRoute()
  @UseGuards(TrustedOriginGuard)
  @HttpCode(HttpStatus.OK)
  async login(
    @Body() body: LoginDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ accessToken: string; refreshToken?: string }> {
    const result = await this.authService.login(body.email, body.password, {
      userAgent:
        typeof request.headers["user-agent"] === "string"
          ? request.headers["user-agent"]
          : undefined,
      ipAddress:
        typeof request.headers["x-forwarded-for"] === "string"
          ? request.headers["x-forwarded-for"].split(",")[0]?.trim()
          : request.socket.remoteAddress,
    });
    this.setRefreshCookie(response, result.refreshToken);
    return body.clientType === "api"
      ? { accessToken: result.accessToken, refreshToken: result.refreshToken }
      : { accessToken: result.accessToken };
  }

  @Post("refresh")
  @PublicRoute()
  @UseGuards(TrustedOriginGuard)
  @HttpCode(HttpStatus.OK)
  async refresh(
    @Body() body: RefreshDto,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ accessToken: string; refreshToken?: string }> {
    const refreshToken =
      body.refreshToken ??
      this.readCookie(request.headers.cookie, "spacimore_refresh");
    if (!refreshToken) {
      throw new UnauthorizedException("Refresh authentication is required.");
    }
    const result = await this.authService.refresh(refreshToken);
    this.setRefreshCookie(response, result.refreshToken);
    return body.refreshToken
      ? { accessToken: result.accessToken, refreshToken: result.refreshToken }
      : { accessToken: result.accessToken };
  }

  @Post("logout")
  @UseGuards(TrustedOriginGuard, AccessAuthGuard, AuthenticatedPrincipalGuard)
  @HttpCode(HttpStatus.OK)
  async logout(
    @RequestUser() principal: AuthenticatedPrincipal,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ message: string }> {
    await this.authService.logout(principal);
    this.clearRefreshCookie(response);
    return { message: "Logged out." };
  }

  @Post("logout-all")
  @UseGuards(TrustedOriginGuard, AccessAuthGuard, AuthenticatedPrincipalGuard)
  @HttpCode(HttpStatus.OK)
  async logoutAll(
    @RequestUser() principal: AuthenticatedPrincipal,
    @Res({ passthrough: true }) response: Response,
  ): Promise<{ message: string }> {
    await this.authService.logoutAll(principal.id);
    this.clearRefreshCookie(response);
    return { message: "All sessions logged out." };
  }

  @Get("me")
  @UseGuards(AccessAuthGuard, AuthenticatedPrincipalGuard)
  async me(
    @RequestUser() principal: AuthenticatedPrincipal,
  ) {
    return this.authService.me(principal.id);
  }

  private setRefreshCookie(response: Response, refreshToken: string): void {
    response.cookie("spacimore_refresh", refreshToken, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "strict" : "lax",
      path: "/api/v1/auth",
      maxAge: 7 * 24 * 60 * 60 * 1000,
    });
  }

  private clearRefreshCookie(response: Response): void {
    response.clearCookie("spacimore_refresh", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: process.env.NODE_ENV === "production" ? "strict" : "lax",
      path: "/api/v1/auth",
    });
  }

  private readCookie(
    cookieHeader: string | undefined,
    name: string,
  ): string | undefined {
    if (!cookieHeader) return undefined;
    const prefix = `${encodeURIComponent(name)}=`;
    for (const entry of cookieHeader.split(";")) {
      const trimmed = entry.trim();
      if (trimmed.startsWith(prefix)) {
        return decodeURIComponent(trimmed.slice(prefix.length));
      }
    }
    return undefined;
  }
}
