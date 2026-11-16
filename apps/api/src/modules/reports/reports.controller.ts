import { Body, Controller, Get, Post, Query, ServiceUnavailableException } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString, Matches } from 'class-validator';
import { AuthUser, CurrentUser } from '../../common/decorators/current-user.decorator';
import { AiPolishService, PolishTone } from './ai-polish.service';
import { ReportsService } from './reports.service';

class WeekQueryDto {
  @ApiPropertyOptional({ example: '2026-10-26' })
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'weekStart 需为 yyyy-MM-dd 格式' })
  weekStart?: string;
}

class GenerateReportDto {
  @ApiPropertyOptional({ example: '2026-10-26' })
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  weekStart?: string;
}

class PolishReportDto {
  @ApiPropertyOptional({ example: '2026-10-26' })
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  weekStart?: string;

  @ApiPropertyOptional({ enum: ['encouraging', 'concise', 'reflective'] })
  @IsOptional()
  @IsEnum(['encouraging', 'concise', 'reflective'])
  tone?: PolishTone;
}

@ApiBearerAuth()
@ApiTags('reports')
@Controller('reports')
export class ReportsController {
  constructor(
    private readonly reportsService: ReportsService,
    private readonly aiPolish: AiPolishService,
  ) {}

  @Get('weekly')
  @ApiOperation({ summary: '获取某周或最新周报（只读；未生成返回 404，生成走 POST /weekly/generate）' })
  latest(@CurrentUser() user: AuthUser, @Query() dto: WeekQueryDto) {
    return this.reportsService.latest(user.id, dto.weekStart);
  }

  @Get('history')
  @ApiOperation({ summary: '获取历史周报概览列表' })
  history(@CurrentUser() user: AuthUser) {
    return this.reportsService.history(user.id);
  }

  @Post('weekly/generate')
  @ApiOperation({ summary: '手动生成或重新生成周报' })
  generate(@CurrentUser() user: AuthUser, @Body() dto: GenerateReportDto) {
    return this.reportsService.generate(user.id, dto.weekStart);
  }

  @Post('weekly/polish')
  @ApiOperation({ summary: 'AI 润色周报（需服务端 LLM_ENABLED=true，默认关闭）' })
  async polish(@CurrentUser() user: AuthUser, @Body() dto: PolishReportDto) {
    if (!this.aiPolish.isEnabled()) {
      throw new ServiceUnavailableException('AI 润色未启用：服务端设置 LLM_ENABLED=true 后可用');
    }
    const payload = await this.reportsService.latest(user.id, dto.weekStart);
    return this.aiPolish.polish(payload, dto.tone);
  }
}
