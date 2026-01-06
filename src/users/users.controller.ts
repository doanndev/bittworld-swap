import { Controller, Post, Get, Body, Res, Req, Request, UseGuards, HttpStatus, UnauthorizedException } from '@nestjs/common';
import { Request as ExpressRequest, Response } from 'express';
import { UsersService } from './users.service';
import { LoginDto } from './dto/login.dto';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';

@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Post('login')
  async login(@Body() loginDto: LoginDto, @Res() res: Response) {
    try {
      const result = await this.usersService.login(loginDto);

      // Set http-only cookies
      res.cookie('access_token', result.accessToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production', // chỉ gửi qua HTTPS trong production
        sameSite: 'strict',
        maxAge: 15 * 60 * 1000, // 15 phút
      });

      res.cookie('refresh_token', result.refreshToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'strict',
        maxAge: 7 * 24 * 60 * 60 * 1000, // 7 ngày
      });

      const statusCode = HttpStatus.OK;
      return res.status(statusCode).json({
        statusCode,
        message: 'Login successful',
        data: {
          user: result.user,
        },
      });
    } catch (error) {
      const statusCode = error.status || HttpStatus.BAD_REQUEST;
      return res.status(statusCode).json({
        statusCode,
        message: error.message || 'Login failed',
        data: null,
      });
    }
  }

  @Post('refresh-token')
  async refreshToken(@Req() req: ExpressRequest, @Body() body: { refreshToken?: string }, @Res() res: Response) {
    try {
      // Lấy refresh token từ cookie hoặc body
      const refreshToken = req.cookies?.refresh_token || body?.refreshToken;

      if (!refreshToken) {
        throw new UnauthorizedException('Refresh token is required');
      }

      const result = await this.usersService.refreshToken(refreshToken);

      // Set http-only cookies với tokens mới
      res.cookie('access_token', result.accessToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'strict',
        maxAge: 15 * 60 * 1000, // 15 phút
      });

      res.cookie('refresh_token', result.refreshToken, {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'strict',
        maxAge: 7 * 24 * 60 * 60 * 1000, // 7 ngày
      });

      const statusCode = HttpStatus.OK;
      return res.status(statusCode).json({
        statusCode,
        message: 'Token refreshed successfully',
        data: {
          user: result.user,
        },
      });
    } catch (error) {
      const statusCode = error.status || HttpStatus.UNAUTHORIZED;
      return res.status(statusCode).json({
        statusCode,
        message: error.message || 'Token refresh failed',
        data: null,
      });
    }
  }

  @Post('logout')
  async logout(@Res() res: Response) {
    try {
      // Xóa cookies bằng cách set maxAge = 0
      res.cookie('access_token', '', {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'strict',
        maxAge: 0, // Xóa cookie ngay lập tức
      });

      res.cookie('refresh_token', '', {
        httpOnly: true,
        secure: process.env.NODE_ENV === 'production',
        sameSite: 'strict',
        maxAge: 0, // Xóa cookie ngay lập tức
      });

      const statusCode = HttpStatus.OK;
      return res.status(statusCode).json({
        statusCode,
        message: 'Logout successful',
        data: null,
      });
    } catch (error) {
      const statusCode = error.status || HttpStatus.INTERNAL_SERVER_ERROR;
      return res.status(statusCode).json({
        statusCode,
        message: error.message || 'Logout failed',
        data: null,
      });
    }
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  async getMe(@Request() req: any, @Res() res: Response) {
    try {
      const userId = req.user?.uid || req.user?.sub;
      
      if (!userId) {
        throw new UnauthorizedException('User not authenticated');
      }

      const user = await this.usersService.getMe(userId);

      const statusCode = HttpStatus.OK;
      return res.status(statusCode).json({
        statusCode,
        message: 'Get user information successfully',
        data: {
          user,
        },
      });
    } catch (error) {
      const statusCode = error.status || HttpStatus.UNAUTHORIZED;
      return res.status(statusCode).json({
        statusCode,
        message: error.message || 'Get user information failed',
        data: null,
      });
    }
  }
}

