import { Injectable } from '@nestjs/common';

export interface ExecutionMetrics {
  executionTime: number;
  nodesExecuted: number;
  cacheHits: number;
  cacheMisses: number;
}

export interface WorkflowStats {
  totalExecutions: number;
  successfulExecutions: number;
  failedExecutions: number;
  averageExecutionTime: number;
  minExecutionTime: number;
  maxExecutionTime: number;
  totalCacheHits: number;
  totalCacheMisses: number;
  cacheHitRate: number;
  lastExecuted: Date;
}

@Injectable()
export class WorkflowMetrics {
  private readonly metrics = new Map<string, ExecutionMetrics[]>();
  private readonly stats = new Map<string, WorkflowStats>();

  /**
   * Record workflow execution metrics
   */
  recordExecution(workflowId: string, metrics: ExecutionMetrics): void {
    // Store individual execution metrics
    if (!this.metrics.has(workflowId)) {
      this.metrics.set(workflowId, []);
    }
    this.metrics.get(workflowId)!.push(metrics);

    // Update aggregated stats
    this.updateStats(workflowId, metrics, true);
  }

  /**
   * Record failed execution
   */
  recordFailure(workflowId: string, executionTime: number): void {
    const metrics: ExecutionMetrics = {
      executionTime,
      nodesExecuted: 0,
      cacheHits: 0,
      cacheMisses: 0,
    };

    if (!this.metrics.has(workflowId)) {
      this.metrics.set(workflowId, []);
    }
    this.metrics.get(workflowId)!.push(metrics);

    this.updateStats(workflowId, metrics, false);
  }

  /**
   * Get metrics for a specific workflow
   */
  getMetrics(workflowId?: string): any {
    if (workflowId) {
      return {
        individual: this.metrics.get(workflowId) || [],
        stats: this.stats.get(workflowId) || this.createEmptyStats(),
      };
    }

    // Return all metrics
    const allMetrics = {};
    const allStats = {};

    this.metrics.forEach((metrics, id) => {
      allMetrics[id] = metrics;
    });

    this.stats.forEach((stats, id) => {
      allStats[id] = stats;
    });

    return {
      individual: allMetrics,
      stats: allStats,
      summary: this.getGlobalSummary(),
    };
  }

  /**
   * Get top-level summary across all workflows
   */
  private getGlobalSummary(): any {
    const allStats = Array.from(this.stats.values());
    
    if (allStats.length === 0) {
      return {
        totalWorkflows: 0,
        totalExecutions: 0,
        overallCacheHitRate: 0,
        averageExecutionTime: 0,
      };
    }

    const totalExecutions = allStats.reduce((sum, stats) => sum + stats.totalExecutions, 0);
    const totalCacheHits = allStats.reduce((sum, stats) => sum + stats.totalCacheHits, 0);
    const totalCacheMisses = allStats.reduce((sum, stats) => sum + stats.totalCacheMisses, 0);
    const avgExecutionTime = allStats.reduce(
      (sum, stats) => sum + (stats.averageExecutionTime * stats.totalExecutions),
      0,
    ) / Math.max(totalExecutions, 1);

    return {
      totalWorkflows: allStats.length,
      totalExecutions,
      overallCacheHitRate: totalCacheHits + totalCacheMisses > 0 
        ? totalCacheHits / (totalCacheHits + totalCacheMisses) 
        : 0,
      averageExecutionTime: avgExecutionTime,
    };
  }

  /**
   * Update aggregated statistics
   */
  private updateStats(workflowId: string, metrics: ExecutionMetrics, success: boolean): void {
    let stats = this.stats.get(workflowId);
    
    if (!stats) {
      stats = this.createEmptyStats();
      this.stats.set(workflowId, stats);
    }

    stats.totalExecutions++;
    if (success) {
      stats.successfulExecutions++;
    } else {
      stats.failedExecutions++;
    }

    stats.totalCacheHits += metrics.cacheHits;
    stats.totalCacheMisses += metrics.cacheMisses;
    stats.cacheHitRate = stats.totalCacheHits + stats.totalCacheMisses > 0
      ? stats.totalCacheHits / (stats.totalCacheHits + stats.totalCacheMisses)
      : 0;

    // Update execution time stats
    const totalTime = stats.averageExecutionTime * (stats.totalExecutions - 1) + metrics.executionTime;
    stats.averageExecutionTime = totalTime / stats.totalExecutions;
    
    if (stats.minExecutionTime === 0 || metrics.executionTime < stats.minExecutionTime) {
      stats.minExecutionTime = metrics.executionTime;
    }
    
    if (metrics.executionTime > stats.maxExecutionTime) {
      stats.maxExecutionTime = metrics.executionTime;
    }

    stats.lastExecuted = new Date();
  }

  /**
   * Create empty stats object
   */
  private createEmptyStats(): WorkflowStats {
    return {
      totalExecutions: 0,
      successfulExecutions: 0,
      failedExecutions: 0,
      averageExecutionTime: 0,
      minExecutionTime: 0,
      maxExecutionTime: 0,
      totalCacheHits: 0,
      totalCacheMisses: 0,
      cacheHitRate: 0,
      lastExecuted: new Date(),
    };
  }

  /**
   * Clear metrics for a workflow
   */
  clearWorkflowMetrics(workflowId: string): void {
    this.metrics.delete(workflowId);
    this.stats.delete(workflowId);
  }

  /**
   * Clear all metrics
   */
  clearAllMetrics(): void {
    this.metrics.clear();
    this.stats.clear();
  }

  /**
   * Get recent executions for a workflow
   */
  getRecentExecutions(workflowId: string, limit = 10): ExecutionMetrics[] {
    const executions = this.metrics.get(workflowId) || [];
    return executions.slice(-limit);
  }

  /**
   * Export metrics as JSON
   */
  exportMetrics(): string {
    return JSON.stringify({
      individual: Object.fromEntries(this.metrics.entries()),
      stats: Object.fromEntries(this.stats.entries()),
      exportedAt: new Date().toISOString(),
    }, null, 2);
  }
}