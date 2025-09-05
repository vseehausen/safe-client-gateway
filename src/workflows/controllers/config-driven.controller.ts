import {
  Controller,
  All,
  Req,
  Res,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';
import { ApiTags, ApiOperation } from '@nestjs/swagger';
import { WorkflowEngine } from '../engine/workflow-engine';
import { WorkflowConfigService } from '../services/workflow-config.service';
import { z } from 'zod';

@ApiTags('api')
@Controller()
export class ConfigDrivenController {
  private readonly logger = new Logger(ConfigDrivenController.name);

  constructor(
    private readonly workflowEngine: WorkflowEngine,
    private readonly configService: WorkflowConfigService,
  ) {}

  @All('*')
  @ApiOperation({ summary: 'Config-driven API endpoint handler' })
  async handleRequest(@Req() req: Request, @Res() res: Response) {
    try {
      // Find matching endpoint configuration
      const endpoint = this.configService.getEndpoint(req.method, req.path);
      
      if (!endpoint) {
        // No configuration found - pass through to next handler
        return res.status(404).json({
          error: 'Endpoint not configured',
          method: req.method,
          path: req.path,
        });
      }

      this.logger.debug(`Handling ${req.method} ${req.path} with workflow ${endpoint.workflowId}`);

      // Validate request if validation rules are configured
      const validatedInput = await this.validateRequest(req, endpoint);

      // Execute the configured workflow
      const result = await this.workflowEngine.executeWorkflow(
        endpoint.workflowId,
        validatedInput,
      );

      if (!result.success) {
        this.logger.error(
          `Workflow execution failed for ${endpoint.workflowId}`,
          result.error,
        );
        
        return res.status(500).json({
          error: 'Workflow execution failed',
          message: result.error?.message,
          workflowId: endpoint.workflowId,
        });
      }

      // Set cache headers if configured
      if (endpoint.cache?.enabled && endpoint.cache.headers) {
        endpoint.cache.headers.forEach(header => {
          if (header === 'cache-control' && endpoint.cache?.ttl) {
            res.setHeader('Cache-Control', `public, max-age=${endpoint.cache.ttl}`);
          }
        });
      }

      // Return successful result
      res.json(result.data);

    } catch (error) {
      this.logger.error(`Request handling failed for ${req.method} ${req.path}`, error);
      
      if (error instanceof HttpException) {
        return res.status(error.getStatus()).json({
          error: error.message,
        });
      }

      res.status(500).json({
        error: 'Internal server error',
        message: error.message,
      });
    }
  }

  /**
   * Validate request against endpoint configuration
   */
  private async validateRequest(req: Request, endpoint: any): Promise<any> {
    const input: any = {
      method: req.method,
      path: req.path,
      headers: req.headers,
      query: req.query,
      params: req.params,
      body: req.body,
    };

    // Validate path parameters
    if (endpoint.validation?.params) {
      try {
        const paramsSchema = this.createZodSchema(endpoint.validation.params);
        input.params = paramsSchema.parse(req.params);
      } catch (error) {
        throw new HttpException(
          `Invalid path parameters: ${error.message}`,
          HttpStatus.BAD_REQUEST,
        );
      }
    }

    // Validate query parameters
    if (endpoint.validation?.query) {
      try {
        const querySchema = this.createZodSchema(endpoint.validation.query);
        input.query = querySchema.parse(req.query);
      } catch (error) {
        throw new HttpException(
          `Invalid query parameters: ${error.message}`,
          HttpStatus.BAD_REQUEST,
        );
      }
    }

    // Validate request body
    if (endpoint.validation?.body && req.body) {
      try {
        const bodySchema = this.createZodSchemaFromString(endpoint.validation.body);
        input.body = bodySchema.parse(req.body);
      } catch (error) {
        throw new HttpException(
          `Invalid request body: ${error.message}`,
          HttpStatus.BAD_REQUEST,
        );
      }
    }

    return input;
  }

  /**
   * Create Zod schema from configuration object
   */
  private createZodSchema(schemaConfig: Record<string, string>): z.ZodSchema {
    const shape: Record<string, z.ZodSchema> = {};

    Object.entries(schemaConfig).forEach(([key, type]) => {
      switch (type) {
        case 'string':
          shape[key] = z.string();
          break;
        case 'number':
          shape[key] = z.number();
          break;
        case 'boolean':
          shape[key] = z.boolean();
          break;
        case 'string-optional':
          shape[key] = z.string().optional();
          break;
        case 'number-optional':
          shape[key] = z.number().optional();
          break;
        case 'boolean-optional':
          shape[key] = z.boolean().optional();
          break;
        default:
          // Try to parse as complex Zod schema string
          try {
            shape[key] = this.parseZodSchemaString(type);
          } catch {
            // Fallback to string
            shape[key] = z.string();
          }
      }
    });

    return z.object(shape);
  }

  /**
   * Create Zod schema from string representation
   */
  private createZodSchemaFromString(schemaString: string): z.ZodSchema {
    try {
      // This is a simplified parser - in production you might want a more robust solution
      return this.parseZodSchemaString(schemaString);
    } catch (error) {
      this.logger.warn(`Failed to parse schema string: ${schemaString}`, error);
      return z.any(); // Fallback to accept any input
    }
  }

  /**
   * Parse Zod schema from string (simplified implementation)
   */
  private parseZodSchemaString(schemaString: string): z.ZodSchema {
    // This is a very basic implementation
    // In a production system, you'd want a more sophisticated schema parser
    
    if (schemaString.includes('z.string()')) {
      return z.string();
    } else if (schemaString.includes('z.number()')) {
      return z.number();
    } else if (schemaString.includes('z.boolean()')) {
      return z.boolean();
    } else if (schemaString.includes('z.array(')) {
      return z.array(z.any());
    } else if (schemaString.includes('z.object(')) {
      return z.object({});
    }
    
    return z.any();
  }

  /**
   * Apply rate limiting if configured
   */
  private async applyRateLimit(req: Request, endpoint: any): Promise<void> {
    if (!endpoint.rateLimit) {
      return;
    }

    // This is a placeholder - you'd implement actual rate limiting logic here
    // using Redis or an in-memory store
    
    const { max, window, keyGenerator } = endpoint.rateLimit;
    const key = keyGenerator 
      ? this.generateRateLimitKey(req, keyGenerator)
      : req.ip;
    
    // Rate limiting logic would go here
    // For now, just log the attempt
    this.logger.debug(`Rate limit check for key: ${key}, max: ${max}, window: ${window}s`);
  }

  /**
   * Generate rate limit key
   */
  private generateRateLimitKey(req: Request, keyGenerator: string): string {
    // Simple key generation based on common patterns
    switch (keyGenerator) {
      case 'ip':
        return req.ip;
      case 'user':
        return (req as any).user?.id || req.ip;
      case 'path':
        return `${req.path}:${req.ip}`;
      default:
        return req.ip;
    }
  }
}