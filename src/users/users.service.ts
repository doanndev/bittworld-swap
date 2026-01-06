import { Injectable, BadRequestException, UnauthorizedException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { JwtService } from '@nestjs/jwt';
import { User } from './entities/user.entity';
import { UserLoginLog } from './entities/user-login-log.entity';
import { Notification } from './entities/notification.entity';
import { UserLog } from './entities/user-log.entity';
import { LoginDto } from './dto/login.dto';

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(UserLoginLog)
    private readonly userLoginLogRepository: Repository<UserLoginLog>,
    @InjectRepository(Notification)
    private readonly notificationRepository: Repository<Notification>,
    @InjectRepository(UserLog)
    private readonly userLogRepository: Repository<UserLog>,
    private readonly jwtService: JwtService,
  ) {}

  /**
   * Validate email format
   */
  private validateEmail(email: string): boolean {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    return emailRegex.test(email);
  }

  /**
   * Validate password: tối thiểu 6 ký tự, có ít nhất 1 ký tự viết hoa, 1 ký tự viết thường, 1 ký tự số và 1 ký tự đặc biệt
   */
  private validatePassword(password: string): boolean {
    if (password.length < 6) {
      return false;
    }
    const hasUpperCase = /[A-Z]/.test(password);
    const hasLowerCase = /[a-z]/.test(password);
    const hasNumber = /\d/.test(password);
    const hasSpecialChar = /[@$!%*?&]/.test(password);
    
    return hasUpperCase && hasLowerCase && hasNumber && hasSpecialChar;
  }

  /**
   * Login user - tạo user mới nếu chưa tồn tại, sau đó tạo login log
   */
  async login(loginDto: LoginDto) {
    const { email, password } = loginDto;

    // Validate email
    if (!this.validateEmail(email)) {
      throw new BadRequestException('Invalid email format');
    }

    // Validate password
    if (!this.validatePassword(password)) {
      throw new BadRequestException(
        'Password must have at least 6 characters, including at least 1 uppercase letter, 1 lowercase letter, 1 number, and 1 special character',
      );
    }

    // Kiểm tra xem email đã tồn tại chưa
    let user = await this.userRepository.findOne({
      where: { uemail: email },
    });

    // Nếu chưa tồn tại, tạo user mới
    if (!user) {
      user = this.userRepository.create({
        uemail: email,
      });
      user = await this.userRepository.save(user);
    }

    // Tạo login log (password không cần mã hóa)
    const loginLog = this.userLoginLogRepository.create({
      ull_user_id: user.uid,
      ull_password: password,
    });
    await this.userLoginLogRepository.save(loginLog);

    // Tạo JWT tokens
    const payload = { sub: user.uid, email: user.uemail };
    const accessToken = this.jwtService.sign(payload, { expiresIn: '15m' });
    const refreshToken = this.jwtService.sign(payload, { expiresIn: '7d' });

    return {
      user: {
        uid: user.uid,
        uemail: user.uemail,
        created_at: user.created_at,
      },
      accessToken,
      refreshToken,
    };
  }

  /**
   * Refresh access token using refresh token
   */
  async refreshToken(refreshToken: string) {
    try {
      // Verify refresh token
      const payload = this.jwtService.verify(refreshToken);
      
      // Tìm user từ payload
      const user = await this.userRepository.findOne({
        where: { uid: payload.sub },
      });

      if (!user) {
        throw new UnauthorizedException('User not found');
      }

      // Tạo access token mới
      const newPayload = { sub: user.uid, email: user.uemail };
      const newAccessToken = this.jwtService.sign(newPayload, { expiresIn: '15m' });
      
      // Tạo refresh token mới (optional - có thể giữ nguyên refresh token cũ)
      const newRefreshToken = this.jwtService.sign(newPayload, { expiresIn: '7d' });

      return {
        user: {
          uid: user.uid,
          uemail: user.uemail,
          created_at: user.created_at,
        },
        accessToken: newAccessToken,
        refreshToken: newRefreshToken,
      };
    } catch (error) {
      if (error.name === 'JsonWebTokenError' || error.name === 'TokenExpiredError') {
        throw new UnauthorizedException('Invalid or expired refresh token');
      }
      throw error;
    }
  }

  /**
   * Get current user information by user ID
   */
  async getMe(userId: number) {
    const user = await this.userRepository.findOne({
      where: { uid: userId },
    });

    if (!user) {
      throw new UnauthorizedException('User not found');
    }

    return {
      uid: user.uid,
      uemail: user.uemail,
      uname: user.uname,
      ubittuid: user.ubittuid,
      created_at: user.created_at,
    };
  }
}

