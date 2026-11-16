import { Module } from '@nestjs/common';
import { AiPolishService } from './ai-polish.service';
import { ReportsController } from './reports.controller';
import { ReportsService } from './reports.service';

@Module({
  controllers: [ReportsController],
  providers: [ReportsService, AiPolishService],
  exports: [ReportsService, AiPolishService],
})
export class ReportsModule {}
