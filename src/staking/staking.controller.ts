import { Controller, Post, Get, Body, Query, Param, Request, UseGuards, HttpStatus, Res } from '@nestjs/common';
import { Response } from 'express';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { StakingService } from './staking.service';
import { JoinStakingDto } from './dto/join-staking.dto';
import { GetStakingHistoriesDto } from './dto/get-staking-histories.dto';

@Controller('staking')
export class StakingController {
  constructor(private readonly stakingService: StakingService) {}

  @Post('join')
  @UseGuards(JwtAuthGuard)
  async joinStaking(@Request() req: any, @Body() joinStakingDto: JoinStakingDto, @Res() res: Response) {
    try {
      const userId = req.user?.uid || req.user?.sub;
      if (!userId) {
        return res.status(HttpStatus.UNAUTHORIZED).json({
          statusCode: HttpStatus.UNAUTHORIZED,
          message: 'User not authenticated',
          data: null,
        });
      }

      const result = await this.stakingService.joinStaking(userId, joinStakingDto);

      return res.status(HttpStatus.OK).json({
        statusCode: HttpStatus.OK,
        message: 'Join staking successfully',
        data: result,
      });
    } catch (error) {
      const statusCode = error.status || HttpStatus.BAD_REQUEST;
      return res.status(statusCode).json({
        statusCode,
        message: error.message || 'Join staking failed',
        data: null,
      });
    }
  }

  @Get('histories')
  @UseGuards(JwtAuthGuard)
  async getStakingHistories(@Request() req: any, @Query() queryDto: GetStakingHistoriesDto, @Res() res: Response) {
    try {
      const userId = req.user?.uid || req.user?.sub;
      if (!userId) {
        return res.status(HttpStatus.UNAUTHORIZED).json({
          statusCode: HttpStatus.UNAUTHORIZED,
          message: 'User not authenticated',
          data: null,
        });
      }

      const histories = await this.stakingService.getStakingHistories(userId, queryDto);

      return res.status(HttpStatus.OK).json({
        statusCode: HttpStatus.OK,
        message: 'Get staking histories successfully',
        data: histories,
      });
    } catch (error) {
      const statusCode = error.status || HttpStatus.BAD_REQUEST;
      return res.status(statusCode).json({
        statusCode,
        message: error.message || 'Failed to get staking histories',
        data: null,
      });
    }
  }

  @Post('reward/:id')
  @UseGuards(JwtAuthGuard)
  async claimReward(@Request() req: any, @Param('id') id: string, @Res() res: Response) {
    try {
      const userId = req.user?.uid || req.user?.sub;
      if (!userId) {
        return res.status(HttpStatus.UNAUTHORIZED).json({
          statusCode: HttpStatus.UNAUTHORIZED,
          message: 'User not authenticated',
          data: null,
        });
      }

      const stakingLockId = parseInt(id, 10);
      if (isNaN(stakingLockId)) {
        return res.status(HttpStatus.BAD_REQUEST).json({
          statusCode: HttpStatus.BAD_REQUEST,
          message: 'Invalid staking lock ID',
          data: null,
        });
      }

      const result = await this.stakingService.claimReward(userId, stakingLockId);

      return res.status(HttpStatus.OK).json({
        statusCode: HttpStatus.OK,
        message: 'Claim reward successfully',
        data: result,
      });
    } catch (error) {
      const statusCode = error.status || HttpStatus.BAD_REQUEST;
      return res.status(statusCode).json({
        statusCode,
        message: error.message || 'Claim reward failed',
        data: null,
      });
    }
  }
}

