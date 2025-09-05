import { Injectable, Logger } from '@nestjs/common';
import { ICacheService } from '@/datasources/cache/cache.service.interface';
import { WorkflowExecutionContext } from '../workflow-execution-context';
import type { CacheNode } from '../../schemas/workflow.schema';
import type { NodeExecutionResult } from '../node-executor';

@Injectable()
export class CacheExecutor {
  private readonly logger = new Logger(CacheExecutor.name);

  constructor(private readonly cacheService: ICacheService) {}

  async execute(
    node: CacheNode,
    inputData: any,
    context: WorkflowExecutionContext,
  ): Promise<NodeExecutionResult> {
    const startTime = Date.now();

    try {
      const cacheKey = context.resolveTemplate(node.config.key);
      const { strategy, ttl } = node.config;

      switch (strategy) {
        case 'cache-only':
          return await this.executeCacheOnly(cacheKey, inputData, startTime);
        
        case 'cache-first':
          return await this.executeCacheFirst(cacheKey, inputData, ttl, startTime);
        
        case 'network-first':
          return await this.executeNetworkFirst(cacheKey, inputData, ttl, startTime);
        
        default:
          throw new Error(`Unsupported cache strategy: ${strategy}`);
      }
    } catch (error) {
      this.logger.error(`Cache execution failed for node ${node.id}`, error);
      throw error;
    }
  }

  validate(node: CacheNode): boolean {
    if (!node.config.key) {
      throw new Error(`Cache node ${node.id} missing cache key`);
    }
    
    if (!node.config.ttl || node.config.ttl <= 0) {
      throw new Error(`Cache node ${node.id} missing or invalid TTL`);
    }
    
    return true;
  }

  private async executeCacheOnly(
    cacheKey: string,
    inputData: any,
    startTime: number,
  ): Promise<NodeExecutionResult> {
    const cachedResult = await this.getCachedResult(cacheKey);
    
    if (cachedResult) {
      return {
        data: cachedResult,
        cacheHit: true,
        metrics: {
          executionTime: Date.now() - startTime,
        },
      };
    }
    
    throw new Error(`Cache miss for cache-only strategy: ${cacheKey}`);
  }

  private async executeCacheFirst(
    cacheKey: string,
    inputData: any,
    ttl: number,
    startTime: number,
  ): Promise<NodeExecutionResult> {
    // Try cache first
    const cachedResult = await this.getCachedResult(cacheKey);
    
    if (cachedResult) {
      return {
        data: cachedResult,
        cacheHit: true,
        metrics: {
          executionTime: Date.now() - startTime,
        },
      };
    }

    // Cache miss - store input data and return it
    await this.setCachedResult(cacheKey, inputData, ttl);
    
    return {
      data: inputData,
      cacheHit: false,
      metrics: {
        executionTime: Date.now() - startTime,
      },
    };
  }

  private async executeNetworkFirst(
    cacheKey: string,
    inputData: any,
    ttl: number,
    startTime: number,
  ): Promise<NodeExecutionResult> {
    // Use input data as "fresh" data and cache it
    await this.setCachedResult(cacheKey, inputData, ttl);
    
    return {
      data: inputData,
      cacheHit: false,
      metrics: {
        executionTime: Date.now() - startTime,
      },
    };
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
}