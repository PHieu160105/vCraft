import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ApiBearerAuth, ApiTags } from "@nestjs/swagger";
import { Request, Response } from "express";
import { CurrentUser } from "../../common/decorators/current-user.decorator";
import { AuthGuard } from "./guards/auth.guard";
import { Actor } from "./interfaces/actor.interface";
import { getClientIp } from "../../common/http/proxy-origin";
import { AuthService, RequestMeta } from "./auth.service";

const REFRESH_COOKIE_NAME = "vcraft_rt";
const OAUTH_COOKIE_NAME = "vcraft_oauth";

@ApiTags("auth")
@Controller("auth")
export class AuthController {
  constructor(
    private readonly service: AuthService,
    private readonly config: ConfigService,
  ) {}

  private isSecureCookie(): boolean {
    return this.config.get<string>("NODE_ENV") === "production";
  }

  private requestMeta(req: Request): RequestMeta {
    return {
      userAgent: req.headers["user-agent"] || "",
      ip: getClientIp(req),
    };
  }

  private setRefreshCookie(res: Response, refreshToken: string) {
    res.cookie(REFRESH_COOKIE_NAME, refreshToken, {
      httpOnly: true,
      secure: this.isSecureCookie(),
      sameSite: "lax",
      path: "/api/v1/auth",
      maxAge: this.service.refreshTtlMs,
    });
  }

  private clearRefreshCookie(res: Response) {
    res.clearCookie(REFRESH_COOKIE_NAME, {
      httpOnly: true,
      secure: this.isSecureCookie(),
      sameSite: "lax",
      path: "/api/v1/auth",
    });
  }

  @Get("providers")
  providers() {
    return {
      google: this.service.isGoogleConfigured(),
    };
  }

  @Post("register")
  async register(
    @Body() body: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.service.register(body, this.requestMeta(req));
    this.setRefreshCookie(res, result.refreshToken);
    return { user: result.user, token: result.token };
  }

  @Post("login")
  async login(
    @Body() body: unknown,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const result = await this.service.login(body, this.requestMeta(req));
    this.setRefreshCookie(res, result.refreshToken);
    return { user: result.user, token: result.token };
  }

  @Post("refresh")
  @HttpCode(200)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const rawToken = req.cookies?.[REFRESH_COOKIE_NAME];
    try {
      const result = await this.service.refresh(
        rawToken,
        this.requestMeta(req),
      );
      this.setRefreshCookie(res, result.refreshToken);
      return { user: result.user, token: result.token };
    } catch (error) {
      this.clearRefreshCookie(res);
      throw error;
    }
  }

  @Post("logout")
  @HttpCode(200)
  async logout(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const rawToken = req.cookies?.[REFRESH_COOKIE_NAME];
    this.clearRefreshCookie(res);
    return this.service.logout(rawToken);
  }

  @Post("logout-all")
  @HttpCode(200)
  @ApiBearerAuth()
  @UseGuards(AuthGuard)
  async logoutAll(
    @CurrentUser() actor: Actor,
    @Res({ passthrough: true }) res: Response,
  ) {
    this.clearRefreshCookie(res);
    return this.service.logoutAll(actor.id);
  }

  @Get("sessions")
  @ApiBearerAuth()
  @UseGuards(AuthGuard)
  sessions(@CurrentUser() actor: Actor) {
    return this.service.listSessions(actor.id, actor.sessionId);
  }

  @Delete("sessions/:id")
  @ApiBearerAuth()
  @UseGuards(AuthGuard)
  revokeSession(@CurrentUser() actor: Actor, @Param("id") sessionId: string) {
    return this.service.revokeSession(actor.id, sessionId);
  }

  @Get("google")
  async googleLogin(@Res() res: Response) {
    const { authUrl, oauthCookieToken } =
      await this.service.createGoogleAuthRequest();
    res.cookie(OAUTH_COOKIE_NAME, oauthCookieToken, {
      httpOnly: true,
      secure: this.isSecureCookie(),
      sameSite: "lax",
      path: "/api/v1/auth/google/callback",
      maxAge: 5 * 60 * 1000,
    });
    return res.redirect(302, authUrl);
  }

  @Get("google/callback")
  async googleCallback(
    @Query("code") code: string | undefined,
    @Query("state") state: string | undefined,
    @Query("error") error: string | undefined,
    @Req() req: Request,
    @Res() res: Response,
  ) {
    const oauthCookie = req.cookies?.[OAUTH_COOKIE_NAME];
    res.clearCookie(OAUTH_COOKIE_NAME, {
      httpOnly: true,
      secure: this.isSecureCookie(),
      sameSite: "lax",
      path: "/api/v1/auth/google/callback",
    });

    const publicUrl = this.service.getPublicUrl();
    try {
      const result = await this.service.verifyGoogleCallback(
        { code, state, error },
        oauthCookie,
        this.requestMeta(req),
      );
      this.setRefreshCookie(res, result.refreshToken);
      return res.redirect(302, `${publicUrl}/#/auth/callback`);
    } catch (err: any) {
      const reason = encodeURIComponent(
        typeof err?.message === "string" && /^[a-z0-9_]+$/i.test(err.message)
          ? err.message
          : "oauth_failed",
      );
      return res.redirect(302, `${publicUrl}/#/dang-nhap?oauthError=${reason}`);
    }
  }

  @Get("me")
  @ApiBearerAuth()
  @UseGuards(AuthGuard)
  me(@CurrentUser() actor: Actor) {
    return this.service.getProfile(actor.id);
  }

  @Patch("profile")
  @ApiBearerAuth()
  @UseGuards(AuthGuard)
  updateProfile(@CurrentUser() actor: Actor, @Body() body: unknown) {
    return this.service.updateProfile(actor.id, body);
  }

  @Post("change-password")
  @ApiBearerAuth()
  @UseGuards(AuthGuard)
  changePassword(@CurrentUser() actor: Actor, @Body() body: unknown) {
    return this.service.changePassword(actor.id, body, actor.sessionId);
  }

  @Post("set-password")
  @ApiBearerAuth()
  @UseGuards(AuthGuard)
  setPassword(@CurrentUser() actor: Actor, @Body() body: unknown) {
    return this.service.setPassword(actor.id, body);
  }
}
