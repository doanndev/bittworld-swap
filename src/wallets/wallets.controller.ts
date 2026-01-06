import { Controller, Get, UseGuards, HttpStatus, Res, Query, Request } from '@nestjs/common';
import { Response } from 'express';
import { WalletsService } from './wallets.service';
import { JwtAuthGuard } from '../common/guards/jwt-auth.guard';

@Controller('wallets')
export class WalletsController {
  constructor(private readonly walletsService: WalletsService) {}

  @Get('list-coins')
  @UseGuards(JwtAuthGuard)
  async listCoins(@Res() res: Response) {
    try {
      const coins = await this.walletsService.getActiveCoins();
      const statusCode = HttpStatus.OK;
      return res.status(statusCode).json({
        statusCode,
        message: 'Successfully retrieved list of coins',
        data: coins,
      });
    } catch (error) {
      const statusCode = error.status || HttpStatus.INTERNAL_SERVER_ERROR;
      return res.status(statusCode).json({
        statusCode,
        message: error.message || 'Failed to retrieve list of coins',
        data: null,
      });
    }
  }

  @Get('list-networks')
  @UseGuards(JwtAuthGuard)
  async listNetworks(@Res() res: Response) {
    try {
      const networks = await this.walletsService.getActiveNetworks();
      const statusCode = HttpStatus.OK;
      return res.status(statusCode).json({
        statusCode,
        message: 'Successfully retrieved list of networks',
        data: networks,
      });
    } catch (error) {
      const statusCode = error.status || HttpStatus.INTERNAL_SERVER_ERROR;
      return res.status(statusCode).json({
        statusCode,
        message: error.message || 'Failed to retrieve list of networks',
        data: null,
      });
    }
  }

  @Get('network')
  @UseGuards(JwtAuthGuard)
  async getNetwork(
    @Query('network') network: string,
    @Request() req: any,
    @Res() res: Response,
  ) {
    try {
      const userId = req.user?.sub || req.user?.uid;
      if (!userId) {
        return res.status(HttpStatus.UNAUTHORIZED).json({
          statusCode: HttpStatus.UNAUTHORIZED,
          message: 'User not authenticated',
          data: null,
        });
      }

      if (!network) {
        return res.status(HttpStatus.BAD_REQUEST).json({
          statusCode: HttpStatus.BAD_REQUEST,
          message: 'Network parameter is required',
          data: null,
        });
      }

      const result = await this.walletsService.checkOrCreateWalletNetwork(userId, network);
      const statusCode = HttpStatus.OK;
      return res.status(statusCode).json({
        statusCode,
        message: 'Successfully retrieved wallet network',
        data: result,
      });
    } catch (error) {
      const statusCode = error.status || HttpStatus.INTERNAL_SERVER_ERROR;
      return res.status(statusCode).json({
        statusCode,
        message: error.message || 'Failed to retrieve wallet network',
        data: null,
      });
    }
  }

  @Get('balance')
  @UseGuards(JwtAuthGuard)
  async getBalance(
    @Query('coin') coin: string,
    @Request() req: any,
    @Res() res: Response,
  ) {
    try {
      const userId = req.user?.sub || req.user?.uid;
      if (!userId) {
        return res.status(HttpStatus.UNAUTHORIZED).json({
          statusCode: HttpStatus.UNAUTHORIZED,
          message: 'User not authenticated',
          data: null,
        });
      }

      const balances = await this.walletsService.getWalletBalance(userId, coin);
      const statusCode = HttpStatus.OK;
      return res.status(statusCode).json({
        statusCode,
        message: 'Successfully retrieved wallet balance',
        data: balances,
      });
    } catch (error) {
      const statusCode = error.status || HttpStatus.INTERNAL_SERVER_ERROR;
      return res.status(statusCode).json({
        statusCode,
        message: error.message || 'Failed to retrieve wallet balance',
        data: null,
      });
    }
  }

  @Get('transaction-history')
  @UseGuards(JwtAuthGuard)
  async getTransactionHistory(
    @Query('coin') coin: string,
    @Query('network') network: string,
    @Request() req: any,
    @Res() res: Response,
  ) {
    try {
      const userId = req.user?.sub || req.user?.uid;
      if (!userId) {
        return res.status(HttpStatus.UNAUTHORIZED).json({
          statusCode: HttpStatus.UNAUTHORIZED,
          message: 'User not authenticated',
          data: null,
        });
      }

      if (!coin) {
        return res.status(HttpStatus.BAD_REQUEST).json({
          statusCode: HttpStatus.BAD_REQUEST,
          message: 'Coin parameter is required',
          data: null,
        });
      }

      if (!network) {
        return res.status(HttpStatus.BAD_REQUEST).json({
          statusCode: HttpStatus.BAD_REQUEST,
          message: 'Network parameter is required',
          data: null,
        });
      }

      const histories = await this.walletsService.getTransactionHistory(
        userId,
        coin,
        network,
      );

      const statusCode = HttpStatus.OK;
      return res.status(statusCode).json({
        statusCode,
        message: 'Successfully retrieved transaction history',
        data: histories,
      });
    } catch (error) {
      const statusCode = error.status || HttpStatus.INTERNAL_SERVER_ERROR;
      return res.status(statusCode).json({
        statusCode,
        message: error.message || 'Failed to retrieve transaction history',
        data: null,
      });
    }
  }
}

