import { Injectable, Logger } from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { ICacheService } from '@/datasources/cache/cache.service.interface';
import { WorkflowExecutionContext } from '../workflow-execution-context';
import type { DataSourceNode } from '../../schemas/workflow.schema';
import type { NodeExecutionResult } from '../node-executor';
import { lastValueFrom } from 'rxjs';
import { map, timeout, retry } from 'rxjs/operators';

@Injectable()
export class DataSourceExecutor {
  private readonly logger = new Logger(DataSourceExecutor.name);

  constructor(
    private readonly httpService: HttpService,
    private readonly cacheService: ICacheService,
  ) {}

  async execute(
    node: DataSourceNode,
    inputData: any,
    context: WorkflowExecutionContext,
  ): Promise<NodeExecutionResult> {
    const startTime = Date.now();

    try {
      // Resolve parameters from input data and context
      const resolvedParams = this.resolveParameters(node, inputData, context);
      
      // Build request URL
      const url = this.buildUrl(node.config.endpoint, resolvedParams);
      
      // Check cache first if enabled
      if (node.cache?.enabled) {
        const cacheKey = context.resolveTemplate(node.cache.key);
        const cachedResult = await this.getCachedResult(cacheKey);
        
        if (cachedResult) {
          return {
            data: cachedResult,
            cacheHit: true,
            metrics: {
              executionTime: Date.now() - startTime,
              bytesProcessed: JSON.stringify(cachedResult).length,
            },
          };
        }
      }

      // Make HTTP request
      const result = await this.makeHttpRequest(node, url, resolvedParams);
      
      // Cache result if enabled
      if (node.cache?.enabled) {
        const cacheKey = context.resolveTemplate(node.cache.key);
        await this.setCachedResult(cacheKey, result, node.cache.ttl || 300);
      }

      return {
        data: result,
        cacheHit: false,
        metrics: {
          executionTime: Date.now() - startTime,
          bytesProcessed: JSON.stringify(result).length,
        },
      };

    } catch (error) {
      this.logger.error(`DataSource execution failed for node ${node.id}`, error);
      throw error;
    }
  }

  validate(node: DataSourceNode): boolean {
    if (!node.config.provider) {
      throw new Error(`DataSource node ${node.id} missing provider configuration`);
    }
    
    if (!node.config.endpoint) {
      throw new Error(`DataSource node ${node.id} missing endpoint configuration`);
    }

    return true;
  }

  private resolveParameters(
    node: DataSourceNode,
    inputData: any,
    context: WorkflowExecutionContext,
  ): Record<string, any> {
    const params: Record<string, any> = {};
    
    // Add static parameters
    if (node.config.params?.static) {
      Object.assign(params, node.config.params.static);
    }

    // Add dynamic parameters from input data
    if (node.config.params?.dynamic) {
      Object.entries(node.config.params.dynamic).forEach(([key, path]) => {
        const value = this.getNestedValue(inputData, path);
        if (value !== undefined) {
          params[key] = value;
        }
      });
    }

    return params;
  }

  private buildUrl(endpoint: string, params: Record<string, any>): string {
    let url = endpoint;
    
    // Replace path parameters (e.g., /chains/{chainId} -> /chains/1)
    Object.entries(params).forEach(([key, value]) => {
      url = url.replace(`{${key}}`, encodeURIComponent(String(value)));
    });

    return url;
  }

  private async makeHttpRequest(
    node: DataSourceNode,
    url: string,
    params: Record<string, any>,
  ): Promise<any> {
    const config = node.config;
    const requestConfig: any = {
      url,
      method: config.method || 'GET',
      headers: config.headers || {},
      timeout: config.timeout || 30000,
    };

    // Add query parameters for GET requests
    if (config.method === 'GET' || !config.method) {
      requestConfig.params = params;
    } else {
      // Add body for POST/PUT requests
      requestConfig.data = params;
    }

    const request$ = this.httpService.request(requestConfig).pipe(
      timeout(config.timeout || 30000),
      retry(config.retries || 0),
      map(response => response.data),
    );

    return lastValueFrom(request$);
  }

  private async getCachedResult(cacheKey: string): Promise<any> {
    try {
      const cached = await this.cacheService.get(cacheKey);
      return cached ? JSON.parse(cached) : null;
    } catch (error) {
      this.logger.warn(`Cache read failed for key ${cacheKey}`, error);
      return null;
    }
  }

  private async setCachedResult(cacheKey: string, data: any, ttl: number): Promise<void> {
    try {
      await this.cacheService.set(cacheKey, JSON.stringify(data), ttl);
    } catch (error) {
      this.logger.warn(`Cache write failed for key ${cacheKey}`, error);
    }
  }

  private getNestedValue(obj: any, path: string): any {
    return path.split('.').reduce((current, key) => {
      return current && current[key] !== undefined ? current[key] : undefined;
    }, obj);
  }
}