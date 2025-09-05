import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  Query,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { ApiTags, ApiOperation, ApiResponse } from '@nestjs/swagger';
import { WorkflowEngine } from '../engine/workflow-engine';
import { WorkflowConfigService } from '../services/workflow-config.service';
import { WorkflowRegistrationService } from '../services/workflow-registration.service';

@ApiTags('workflows')
@Controller('workflows')
export class WorkflowController {
  constructor(
    private readonly workflowEngine: WorkflowEngine,
    private readonly configService: WorkflowConfigService,
    private readonly registrationService: WorkflowRegistrationService,
  ) {}

  @Get()
  @ApiOperation({ summary: 'List all available workflows' })
  @ApiResponse({ status: 200, description: 'List of workflow IDs' })
  listWorkflows(): { workflows: string[]; total: number } {
    const workflows = this.workflowEngine.listWorkflows();
    return {
      workflows,
      total: workflows.length,
    };
  }

  @Get('stats')
  @ApiOperation({ summary: 'Get workflow statistics' })
  @ApiResponse({ status: 200, description: 'Workflow execution statistics' })
  getStats() {
    return {
      config: this.configService.getStatistics(),
      registration: this.registrationService.getRegistrationStatus(),
      execution: this.workflowEngine.getMetrics(),
    };
  }

  @Get(':workflowId')
  @ApiOperation({ summary: 'Get workflow definition' })
  @ApiResponse({ status: 200, description: 'Workflow definition' })
  @ApiResponse({ status: 404, description: 'Workflow not found' })
  getWorkflow(@Param('workflowId') workflowId: string) {
    const workflow = this.workflowEngine.getWorkflow(workflowId);
    
    if (!workflow) {
      throw new HttpException(
        `Workflow not found: ${workflowId}`,
        HttpStatus.NOT_FOUND,
      );
    }
    
    return workflow;
  }

  @Post(':workflowId/execute')
  @ApiOperation({ summary: 'Execute a workflow' })
  @ApiResponse({ status: 200, description: 'Workflow execution result' })
  @ApiResponse({ status: 404, description: 'Workflow not found' })
  @ApiResponse({ status: 500, description: 'Workflow execution failed' })
  async executeWorkflow(
    @Param('workflowId') workflowId: string,
    @Body() inputData: any,
  ) {
    const result = await this.workflowEngine.executeWorkflow(workflowId, inputData);
    
    if (!result.success) {
      throw new HttpException(
        `Workflow execution failed: ${result.error?.message}`,
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
    
    return {
      success: true,
      data: result.data,
      metrics: result.metrics,
    };
  }

  @Get(':workflowId/metrics')
  @ApiOperation({ summary: 'Get workflow execution metrics' })
  @ApiResponse({ status: 200, description: 'Workflow metrics' })
  @ApiResponse({ status: 404, description: 'Workflow not found' })
  getWorkflowMetrics(
    @Param('workflowId') workflowId: string,
    @Query('limit') limit?: number,
  ) {
    const workflow = this.workflowEngine.getWorkflow(workflowId);
    
    if (!workflow) {
      throw new HttpException(
        `Workflow not found: ${workflowId}`,
        HttpStatus.NOT_FOUND,
      );
    }
    
    return this.workflowEngine.getMetrics(workflowId);
  }

  @Post('reload')
  @ApiOperation({ summary: 'Reload workflow configurations' })
  @ApiResponse({ status: 200, description: 'Configurations reloaded successfully' })
  async reloadConfigurations() {
    try {
      await this.configService.reloadConfigurations();
      await this.registrationService.reregisterWorkflows();
      
      return {
        success: true,
        message: 'Configurations reloaded successfully',
        stats: this.configService.getStatistics(),
      };
    } catch (error) {
      throw new HttpException(
        `Failed to reload configurations: ${error.message}`,
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }
  }

  @Post('validate')
  @ApiOperation({ summary: 'Validate a workflow configuration' })
  @ApiResponse({ status: 200, description: 'Validation result' })
  validateWorkflow(@Body() workflowData: any) {
    const validation = this.configService.validateWorkflow(workflowData);
    
    return {
      valid: validation.valid,
      errors: validation.errors,
    };
  }

  @Get('endpoints/list')
  @ApiOperation({ summary: 'List all configured endpoints' })
  @ApiResponse({ status: 200, description: 'List of endpoint configurations' })
  listEndpoints() {
    const endpoints = this.configService.getAllEndpoints();
    
    return {
      endpoints: endpoints.map(ep => ({
        method: ep.method,
        path: ep.path,
        workflowId: ep.workflowId,
      })),
      total: endpoints.length,
    };
  }
}