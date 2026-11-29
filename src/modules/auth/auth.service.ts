import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  ServiceUnavailableException,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { JwtService } from "@nestjs/jwt";
import { InjectModel } from "@nestjs/mongoose";
import { compare, hash } from "bcryptjs";
import { OAuth2Client } from "google-auth-library";
import { Model } from "mongoose";
import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { id, parse } from "../../common/validation";
import {
  changePasswordSchema,
  loginInputSchema,
  registerInputSchema,
  setPasswordSchema,
  updateProfileSchema,
} from "./dto/auth.dto";

export interface RequestMeta {
  userAgent?: string;
  ip?: string;
}

export interface GoogleUserProfile {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string;
  picture?: string;
}

const REFRESH_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    @InjectModel("Account")
    private readonly usersModel: Model<Record<string, any>>,
    @InjectModel("RefreshSession")
    private readonly sessionsModel: Model<Record<string, any>>,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  get refreshTtlMs(): number {
    return REFRESH_TTL_MS;
  }

  private hashToken(raw: string): string {
    return createHash("sha256").update(raw).digest("hex");
  }

  private generateOpaqueToken(): string {
    return randomBytes(32).toString("base64url");
  }

  private sanitizeUser(user: any) {
    const providers: string[] =
      Array.isArray(user.authProviders) && user.authProviders.length
        ? user.authProviders
        : user.googleId && !user.passwordHash
          ? ["google"]
          : ["local"];
    return {
      id: String(user._id),
      name: user.name,
      email: user.email,
      role: user.role,
      phone: user.phone || "",
      address: user.address || "",
      avatar: user.avatar || "",
      active: user.active,
      emailVerified: Boolean(user.emailVerified),
      authProviders: providers,
      hasPassword: Boolean(user.passwordHash),
      createdAt: user.createdAt,
    };
  }

  private async issueSession(
    user: any,
    meta: RequestMeta = {},
    existingFamilyId?: string,
  ) {
    const rawRefreshToken = this.generateOpaqueToken();
    const tokenHash = this.hashToken(rawRefreshToken);
    const familyId = existingFamilyId || randomUUID();
    const expiresAt = new Date(Date.now() + REFRESH_TTL_MS);

    const sessionDoc = await this.sessionsModel.create({
      userId: String(user._id),
      familyId,
      tokenHash,
      userAgent: (meta.userAgent || "").slice(0, 300),
      ip: (meta.ip || "").slice(0, 64),
      expiresAt,
      revokedAt: null,
      replacedByHash: null,
    });

    const token = await this.jwt.signAsync({
      sub: String(user._id),
      role: user.role,
      sid: String(sessionDoc._id),
    });

    return {
      user: this.sanitizeUser(user),
      token,
      refreshToken: rawRefreshToken,
      sessionId: String(sessionDoc._id),
    };
  }

  async register(body: unknown, meta: RequestMeta = {}) {
    const data = parse(registerInputSchema, body);
    try {
      const user = await this.usersModel.create({
        name: data.name,
        email: data.email,
        passwordHash: await hash(data.password, 12),
        authProviders: ["local"],
        emailVerified: false,
        role: "buyer",
      });
      return this.issueSession(user, meta);
    } catch (e: any) {
      if (e.code === 11000)
        throw new ConflictException("Email đã được đăng ký");
      throw e;
    }
  }

  async login(body: unknown, meta: RequestMeta = {}) {
    const data = parse(loginInputSchema, body);
    const user = await this.usersModel
      .findOne({ email: data.email, active: true })
      .select("+passwordHash");
    if (!user) {
      throw new UnauthorizedException("Email hoặc mật khẩu không đúng");
    }
    if (!user.passwordHash) {
      throw new UnauthorizedException(
        "Tài khoản này đăng nhập bằng Google. Vui lòng chọn Tiếp tục với Google.",
      );
    }
    if (!(await compare(data.password, user.passwordHash))) {
      throw new UnauthorizedException("Email hoặc mật khẩu không đúng");
    }
    return this.issueSession(user, meta);
  }

  async refresh(rawRefreshToken: string | undefined, meta: RequestMeta = {}) {
    if (!rawRefreshToken || typeof rawRefreshToken !== "string") {
      throw new UnauthorizedException("Phiên đăng nhập đã hết hạn");
    }

    const tokenHash = this.hashToken(rawRefreshToken);
    const session = await this.sessionsModel.findOne({ tokenHash }).lean();

    if (!session) {
      throw new UnauthorizedException("Phiên đăng nhập không hợp lệ");
    }

    // Reuse Detection: if a previously rotated/revoked token is replayed,
    // revoke the entire token family immediately to mitigate session hijacking!
    if (session.revokedAt) {
      await this.sessionsModel.updateMany(
        { familyId: session.familyId, revokedAt: null },
        { $set: { revokedAt: new Date() } },
      );
      this.logger.warn(
        `[SECURITY] Refresh token reuse detected for userId=${session.userId} familyId=${session.familyId}. Entire family revoked.`,
      );
      throw new UnauthorizedException(
        "Phát hiện bất thường phiên đăng nhập. Vui lòng đăng nhập lại.",
      );
    }

    if (new Date(session.expiresAt).getTime() <= Date.now()) {
      throw new UnauthorizedException("Phiên đăng nhập đã hết hạn");
    }

    const user = await this.usersModel
      .findOne({ _id: session.userId, active: true })
      .select("+passwordHash");
    if (!user) {
      await this.revokeAllUserSessions(session.userId);
      throw new UnauthorizedException("Tài khoản không tồn tại hoặc đã bị khóa");
    }

    // Generate next token & atomically rotate the old session record
    const nextRawToken = this.generateOpaqueToken();
    const nextHash = this.hashToken(nextRawToken);
    const now = new Date();

    const rotated = await this.sessionsModel.findOneAndUpdate(
      { _id: session._id, revokedAt: null },
      { $set: { revokedAt: now, replacedByHash: nextHash } },
      { new: true },
    );

    if (!rotated) {
      // Concurrent replay race detected -> revoke entire family
      await this.sessionsModel.updateMany(
        { familyId: session.familyId, revokedAt: null },
        { $set: { revokedAt: now } },
      );
      this.logger.warn(
        `[SECURITY] Concurrent refresh token replay detected for userId=${session.userId} familyId=${session.familyId}. Entire family revoked.`,
      );
      throw new UnauthorizedException(
        "Phát hiện truy cập đồng thời bất thường. Vui lòng đăng nhập lại.",
      );
    }

    const newSessionDoc = await this.sessionsModel.create({
      userId: String(user._id),
      familyId: session.familyId,
      tokenHash: nextHash,
      userAgent: (meta.userAgent || session.userAgent || "").slice(0, 300),
      ip: (meta.ip || session.ip || "").slice(0, 64),
      expiresAt: new Date(Date.now() + REFRESH_TTL_MS),
      revokedAt: null,
      replacedByHash: null,
    });

    const token = await this.jwt.signAsync({
      sub: String(user._id),
      role: user.role,
      sid: String(newSessionDoc._id),
    });

    return {
      user: this.sanitizeUser(user),
      token,
      refreshToken: nextRawToken,
      sessionId: String(newSessionDoc._id),
    };
  }

  async logout(rawRefreshToken?: string) {
    if (rawRefreshToken && typeof rawRefreshToken === "string") {
      const tokenHash = this.hashToken(rawRefreshToken);
      await this.sessionsModel.updateOne(
        { tokenHash, revokedAt: null },
        { $set: { revokedAt: new Date() } },
      );
    }
    return { message: "Đã đăng xuất thành công" };
  }

  async logoutAll(actorId: string) {
    await this.revokeAllUserSessions(actorId);
    return { message: "Đã đăng xuất khỏi tất cả thiết bị" };
  }

  async revokeAllUserSessions(userId: string, exceptSessionId?: string) {
    const filter: Record<string, any> = { userId, revokedAt: null };
    if (exceptSessionId) {
      filter._id = { $ne: exceptSessionId };
    }
    await this.sessionsModel.updateMany(filter, {
      $set: { revokedAt: new Date() },
    });
  }

  async listSessions(actorId: string, currentSessionId?: string) {
    const sessions = await this.sessionsModel
      .find({
        userId: actorId,
        revokedAt: null,
        expiresAt: { $gt: new Date() },
      })
      .sort({ createdAt: -1 })
      .lean();

    return sessions.map((s: any) => ({
      id: String(s._id),
      device: this.describeUserAgent(s.userAgent || ""),
      userAgent: s.userAgent || "",
      ip: s.ip || "",
      createdAt: s.createdAt,
      expiresAt: s.expiresAt,
      current: Boolean(currentSessionId && String(s._id) === currentSessionId),
    }));
  }

  async revokeSession(actorId: string, sessionKey: string) {
    const sid = parse(id, sessionKey);
    const result = await this.sessionsModel.findOneAndUpdate(
      { _id: sid, userId: actorId, revokedAt: null },
      { $set: { revokedAt: new Date() } },
      { new: true },
    );
    if (!result) throw new NotFoundException("Không tìm thấy phiên đăng nhập");
    return { message: "Đã thu hồi phiên đăng nhập" };
  }

  private describeUserAgent(ua: string): string {
    if (!ua) return "Trình duyệt không xác định";
    const browser = /Edg\//i.test(ua)
      ? "Microsoft Edge"
      : /Chrome\//i.test(ua)
        ? "Google Chrome"
        : /Firefox\//i.test(ua)
          ? "Mozilla Firefox"
          : /Safari\//i.test(ua)
            ? "Safari"
            : "Trình duyệt web";
    const os = /Windows/i.test(ua)
      ? "Windows"
      : /Mac OS X|Macintosh/i.test(ua)
        ? "macOS"
        : /Android/i.test(ua)
          ? "Android"
          : /iPhone|iPad/i.test(ua)
            ? "iOS"
            : /Linux/i.test(ua)
              ? "Linux"
              : "";
    return os ? `${browser} trên ${os}` : browser;
  }

  async getProfile(actorId: string) {
    const user = await this.usersModel
      .findById(actorId)
      .select("+passwordHash")
      .lean();
    if (!user || !user.active)
      throw new UnauthorizedException("Tài khoản không tồn tại hoặc đã bị khóa");
    return this.sanitizeUser(user);
  }

  async updateProfile(actorId: string, body: unknown) {
    const data = parse(updateProfileSchema, body);
    const user = await this.usersModel
      .findByIdAndUpdate(actorId, { $set: data }, { new: true })
      .select("+passwordHash")
      .lean();
    if (!user) throw new NotFoundException("Không tìm thấy tài khoản");
    return this.sanitizeUser(user);
  }

  async changePassword(
    actorId: string,
    body: unknown,
    currentSessionId?: string,
  ) {
    const data = parse(changePasswordSchema, body);
    const user = await this.usersModel
      .findById(actorId)
      .select("+passwordHash");
    if (!user) throw new NotFoundException("Không tìm thấy tài khoản");
    if (!user.passwordHash) {
      throw new BadRequestException(
        "Tài khoản chưa có mật khẩu cục bộ. Hãy dùng chức năng thiết lập mật khẩu.",
      );
    }
    const matches = await compare(data.currentPassword, user.passwordHash);
    if (!matches)
      throw new UnauthorizedException("Mật khẩu hiện tại không chính xác");
    user.passwordHash = await hash(data.newPassword, 12);
    if (!Array.isArray(user.authProviders)) user.authProviders = ["local"];
    if (!user.authProviders.includes("local")) user.authProviders.push("local");
    await user.save();
    // Revoke all other sessions on password change for security
    await this.revokeAllUserSessions(actorId, currentSessionId);
    return {
      message:
        "Đổi mật khẩu thành công. Các thiết bị khác đã được đăng xuất để đảm bảo an toàn.",
    };
  }

  async setPassword(actorId: string, body: unknown) {
    const data = parse(setPasswordSchema, body);
    const user = await this.usersModel
      .findById(actorId)
      .select("+passwordHash");
    if (!user) throw new NotFoundException("Không tìm thấy tài khoản");
    if (user.passwordHash) {
      throw new BadRequestException(
        "Tài khoản đã có mật khẩu. Vui lòng sử dụng chức năng Đổi mật khẩu.",
      );
    }
    user.passwordHash = await hash(data.newPassword, 12);
    const providers = Array.isArray(user.authProviders)
      ? user.authProviders
      : [];
    if (!providers.includes("local")) providers.push("local");
    user.authProviders = providers;
    await user.save();
    return { message: "Thiết lập mật khẩu đăng nhập thành công" };
  }

  // ===========================================================================
  // Google OAuth 2.0 Authorization Code Flow + PKCE (S256) + State CSRF Guard
  // ===========================================================================

  isGoogleConfigured(): boolean {
    const clientId = this.config.get<string>("GOOGLE_CLIENT_ID", "").trim();
    const clientSecret = this.config
      .get<string>("GOOGLE_CLIENT_SECRET", "")
      .trim();
    return Boolean(clientId && clientSecret);
  }

  getPublicUrl(): string {
    return this.config
      .get<string>("PUBLIC_URL", "http://localhost:5173")
      .replace(/\/$/, "");
  }

  getGoogleCallbackUrl(): string {
    const explicit = this.config.get<string>("GOOGLE_CALLBACK_URL", "").trim();
    if (explicit) return explicit;
    return `${this.getPublicUrl()}/api/v1/auth/google/callback`;
  }

  async createGoogleAuthRequest() {
    if (!this.isGoogleConfigured()) {
      throw new ServiceUnavailableException(
        "Tính năng đăng nhập bằng Google chưa được cấu hình (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET).",
      );
    }

    const clientId = this.config.get<string>("GOOGLE_CLIENT_ID", "").trim();
    const redirectUri = this.getGoogleCallbackUrl();
    const state = randomBytes(32).toString("base64url");
    const codeVerifier = randomBytes(32).toString("base64url");
    const codeChallenge = createHash("sha256")
      .update(codeVerifier)
      .digest("base64url");

    const oauthCookieToken = await this.jwt.signAsync(
      { state, codeVerifier, purpose: "google_oauth" },
      { expiresIn: "5m" },
    );

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: redirectUri,
      response_type: "code",
      scope: "openid email profile",
      state,
      code_challenge: codeChallenge,
      code_challenge_method: "S256",
      prompt: "select_account",
    });

    return {
      authUrl: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
      oauthCookieToken,
      state,
      codeChallenge,
    };
  }

  async verifyGoogleCallback(
    query: { code?: string; state?: string; error?: string },
    oauthCookieToken: string | undefined,
    meta: RequestMeta = {},
  ) {
    if (query.error) {
      throw new UnauthorizedException("oauth_denied");
    }
    if (!query.code || !query.state || !oauthCookieToken) {
      throw new UnauthorizedException("oauth_invalid_state");
    }

    let decoded: any;
    try {
      decoded = await this.jwt.verifyAsync(oauthCookieToken);
    } catch {
      throw new UnauthorizedException("oauth_expired");
    }

    if (
      decoded?.purpose !== "google_oauth" ||
      typeof decoded.state !== "string" ||
      typeof decoded.codeVerifier !== "string"
    ) {
      throw new UnauthorizedException("oauth_invalid_state");
    }

    // Timing-safe state comparison to prevent CSRF
    const expectedBuf = Buffer.from(decoded.state, "utf8");
    const receivedBuf = Buffer.from(query.state, "utf8");
    if (
      expectedBuf.length !== receivedBuf.length ||
      !timingSafeEqual(expectedBuf, receivedBuf)
    ) {
      throw new UnauthorizedException("oauth_invalid_state");
    }

    const profile = await this.exchangeGoogleCodeForProfile(
      query.code,
      decoded.codeVerifier,
      this.getGoogleCallbackUrl(),
    );

    if (!profile.email || !profile.emailVerified) {
      throw new UnauthorizedException("oauth_unverified_email");
    }

    const user = await this.resolveGoogleAccount(profile);
    return this.issueSession(user, meta);
  }

  async exchangeGoogleCodeForProfile(
    code: string,
    codeVerifier: string,
    redirectUri: string,
  ): Promise<GoogleUserProfile> {
    const clientId = this.config.get<string>("GOOGLE_CLIENT_ID", "").trim();
    const clientSecret = this.config
      .get<string>("GOOGLE_CLIENT_SECRET", "")
      .trim();

    const client = new OAuth2Client(clientId, clientSecret, redirectUri);
    const { tokens } = await client.getToken({
      code,
      codeVerifier,
      redirect_uri: redirectUri,
    });

    if (!tokens.id_token) {
      throw new UnauthorizedException("oauth_missing_id_token");
    }

    const ticket = await client.verifyIdToken({
      idToken: tokens.id_token,
      audience: clientId,
    });

    const payload = ticket.getPayload();
    if (!payload?.sub || !payload?.email) {
      throw new UnauthorizedException("oauth_invalid_token");
    }

    return {
      sub: payload.sub,
      email: payload.email.toLowerCase(),
      emailVerified: Boolean(payload.email_verified),
      name: payload.name || payload.email.split("@")[0],
      picture: payload.picture || "",
    };
  }

  private async resolveGoogleAccount(profile: GoogleUserProfile) {
    const email = profile.email.toLowerCase();

    // 1. Lookup by existing linked googleId
    let user = await this.usersModel
      .findOne({ googleId: profile.sub })
      .select("+passwordHash");
    if (user) {
      if (!user.active) throw new UnauthorizedException("account_locked");
      if (!user.avatar && profile.picture) {
        user.avatar = profile.picture;
        await user.save();
      }
      return user;
    }

    // 2. Lookup by verified email for safe account linking
    user = await this.usersModel.findOne({ email }).select("+passwordHash");
    if (user) {
      if (!user.active) throw new UnauthorizedException("account_locked");
      user.googleId = profile.sub;
      user.emailVerified = true;
      const providers = Array.isArray(user.authProviders)
        ? [...user.authProviders]
        : user.passwordHash
          ? ["local"]
          : [];
      if (!providers.includes("google")) providers.push("google");
      user.authProviders = providers;
      if (!user.avatar && profile.picture) user.avatar = profile.picture;
      await user.save();
      return user;
    }

    // 3. Create new buyer account authenticated via Google
    return this.usersModel.create({
      name: profile.name.slice(0, 100),
      email,
      passwordHash: null,
      googleId: profile.sub,
      authProviders: ["google"],
      emailVerified: true,
      avatar: profile.picture || "",
      role: "buyer",
      active: true,
    });
  }
}
