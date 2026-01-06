import { Controller, Post, Get, Body, Request, UseGuards, HttpStatus, Res } from '@nestjs/common';
import { Response } from 'express';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';
import { SwapsService } from './swaps.service';
import { BuySwapDto } from './dto/buy-swap.dto';

@Controller('swaps')
export class SwapsController {
  constructor(private readonly swapsService: SwapsService) {}

  @Post('buy')
  @UseGuards(JwtAuthGuard)
  async buySwap(@Request() req: any, @Body() buySwapDto: BuySwapDto, @Res() res: Response) {
    try {
      const userId = req.user?.uid || req.user?.sub;
      if (!userId) {
        return res.status(HttpStatus.UNAUTHORIZED).json({
          statusCode: HttpStatus.UNAUTHORIZED,
          message: 'User not authenticated',
          data: null,
        });
      }

      const result = await this.swapsService.buySwap(userId, buySwapDto);

      return res.status(HttpStatus.OK).json({
        statusCode: HttpStatus.OK,
        message: 'Swap executed successfully',
        data: result,
      });
    } catch (error) {
      const statusCode = error.status || HttpStatus.BAD_REQUEST;
      return res.status(statusCode).json({
        statusCode,
        message: error.message || 'Swap failed',
        data: null,
      });
    }
  }

  @Get('histories')
  @UseGuards(JwtAuthGuard)
  async getSwapHistories(@Request() req: any, @Res() res: Response) {
    try {
      const userId = req.user?.uid || req.user?.sub;
      if (!userId) {
        return res.status(HttpStatus.UNAUTHORIZED).json({
          statusCode: HttpStatus.UNAUTHORIZED,
          message: 'User not authenticated',
          data: null,
        });
      }

      const histories = await this.swapsService.getSwapHistories(userId);

      return res.status(HttpStatus.OK).json({
        statusCode: HttpStatus.OK,
        message: 'Get swap histories successfully',
        data: histories,
      });
    } catch (error) {
      const statusCode = error.status || HttpStatus.BAD_REQUEST;
      return res.status(statusCode).json({
        statusCode,
        message: error.message || 'Failed to get swap histories',
        data: null,
      });
    }
  }
}

