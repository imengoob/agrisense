import { Body, Controller, Get, HttpCode, Post, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { CookieOptions, Response } from 'express';
import { Endpoint } from '../../common/endpoint.decorator';
import { AppRequest, AuthUser, CurrentUser } from '../../common/request-context';
import { Env } from '../../config/env';
import { Audited } from '../audit/audited.interceptor';
import { ChangePasswordDto, LoginDto, ProfileDto, SessionDto } from './auth.dto';
import { AuthService, IssuedSession } from './auth.service';

export const REFRESH_COOKIE = 'agrisense_refresh';
const loginLimit = () => Number(process.env.LOGIN_RATE_LIMIT_PER_MINUTE || 10);

@ApiTags('Authentication')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  @Post('login')
  @HttpCode(200)
  @Throttle({ default: { limit: loginLimit, ttl: 60_000 } })
  @Endpoint({
    summary: 'Sign in',
    description:
      'Returns an access token and sets the refresh token as an HttpOnly, SameSite=Strict cookie. Five wrong passwords lock the account for 15 minutes.',
    access: 'public',
    errors: [400, 401],
  })
  async login(
    @Body() dto: LoginDto,
    @Req() req: AppRequest,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SessionDto> {
    return this.respond(res, await this.auth.login(dto.email, dto.password, String(req.id)));
  }

  @Post('refresh')
  @HttpCode(200)
  @ApiCookieAuth(REFRESH_COOKIE)
  @Endpoint({
    summary: 'Renew the session',
    description: 'Rotates the refresh cookie. Replaying an already rotated token revokes the session.',
    access: 'public',
    errors: [401],
  })
  async refresh(@Req() req: AppRequest, @Res({ passthrough: true }) res: Response): Promise<SessionDto> {
    return this.respond(res, await this.auth.refresh(req.cookies?.[REFRESH_COOKIE]));
  }

  @Post('logout')
  @HttpCode(204)
  @ApiCookieAuth(REFRESH_COOKIE)
  @Endpoint({
    summary: 'Sign out',
    description: 'Revokes the session and clears the cookie.',
    access: 'public',
  })
  async logout(@Req() req: AppRequest, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.auth.logout(req.cookies?.[REFRESH_COOKIE]);
    res.clearCookie(REFRESH_COOKIE, this.cookieOptions());
  }

  @Get('me')
  @Endpoint({ summary: 'Get the signed-in user' })
  me(@CurrentUser() user: AuthUser): Promise<ProfileDto> {
    return this.auth.profile(user);
  }

  @Post('change-password')
  @HttpCode(204)
  @Audited('auth.password_changed', 'user')
  @Endpoint({
    summary: 'Change your password',
    description: 'Signs out every device of the account.',
    errors: [400, 422],
  })
  changePassword(@CurrentUser() user: AuthUser, @Body() dto: ChangePasswordDto): Promise<void> {
    return this.auth.changePassword(user, dto.currentPassword, dto.newPassword);
  }

  private respond(res: Response, session: IssuedSession): SessionDto {
    const maxAge = this.config.get('REFRESH_TOKEN_TTL_SEC', { infer: true }) * 1000;
    res.cookie(REFRESH_COOKIE, session.refreshToken, { ...this.cookieOptions(), maxAge });
    return session.body;
  }

  /** SameSite=Strict plus a path limited to /auth is what protects the cookie endpoints from CSRF. */
  private cookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      sameSite: 'strict',
      secure: this.config.get('COOKIE_SECURE', { infer: true }),
      path: '/api/v1/auth',
    };
  }
}
