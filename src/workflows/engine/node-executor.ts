import { Injectable, Logger } from '@nestjs/common';
import { WorkflowExecutionContext } from './workflow-execution-context';
import type {
  Node,
  DataSourceNode,
  TransformNode,
  AggregateNode,
  FilterNode,
  CacheNode,
  MergeNode,
  SplitNode,
  ConditionalNode,
} from '../schemas/workflow.schema';
import { DataSourceExecutor } from './executors/datasource.executor';
import { TransformExecutor } from './executors/transform.executor';
import { AggregateExecutor } from './executors/aggregate.executor';
import { FilterExecutor } from './executors/filter.executor';
import { CacheExecutor } from './executors/cache.executor';
import { MergeExecutor } from './executors/merge.executor';
import { SplitExecutor } from './executors/split.executor';
import { ConditionalExecutor } from './executors/conditional.executor';

export interface NodeExecutionResult {
  data: any;
  cacheHit?: boolean;
  metrics?: {
    executionTime: number;
    bytesProcessed?: number;
    itemsProcessed?: number;
  };
}

@Injectable()
export class NodeExecutor {
  private readonly logger = new Logger(NodeExecutor.name);

  constructor(
    private readonly dataSourceExecutor: DataSourceExecutor,
    private readonly transformExecutor: TransformExecutor,
    private readonly aggregateExecutor: AggregateExecutor,
    private readonly filterExecutor: FilterExecutor,
    private readonly cacheExecutor: CacheExecutor,
    private readonly mergeExecutor: MergeExecutor,
    private readonly splitExecutor: SplitExecutor,
    private readonly conditionalExecutor: ConditionalExecutor,
  ) {}

  /**
   * Execute a node based on its type
   */
  async execute(
    node: Node,
    inputData: any,
    context: WorkflowExecutionContext,
  ): Promise<NodeExecutionResult> {
    const startTime = Date.now();
    
    try {
      this.logger.debug(`Executing node: ${node.id} (${node.type})`);
      
      let result: NodeExecutionResult;

      switch (node.type) {
        case 'datasource':
          result = await this.dataSourceExecutor.execute(
            node as DataSourceNode,
            inputData,
            context,
          );
          break;

        case 'transform':
          result = await this.transformExecutor.execute(
            node as TransformNode,
            inputData,
            context,
          );
          break;

        case 'aggregate':
          result = await this.aggregateExecutor.execute(
            node as AggregateNode,
            inputData,
            context,
          );
          break;

        case 'filter':
          result = await this.filterExecutor.execute(
            node as FilterNode,
            inputData,
            context,
          );
          break;

        case 'cache':
          result = await this.cacheExecutor.execute(
            node as CacheNode,
            inputData,
            context,
          );
          break;

        case 'merge':
          result = await this.mergeExecutor.execute(
            node as MergeNode,
            inputData,
            context,
          );
          break;

        case 'split':
          result = await this.splitExecutor.execute(
            node as SplitNode,
            inputData,
            context,
          );
          break;

        case 'conditional':
          result = await this.conditionalExecutor.execute(
            node as ConditionalNode,
            inputData,
            context,
          );
          break;

        default:
          throw new Error(`Unknown node type: ${(node as any).type}`);
      }

      // Add execution metrics
      result.metrics = {
        ...result.metrics,
        executionTime: Date.now() - startTime,
      };

      // Store result in context
      context.setNodeResult(node.id, result.data);

      this.logger.debug(
        `Node execution completed: ${node.id} in ${result.metrics.executionTime}ms`,
      );

      return result;

    } catch (error) {
      const executionTime = Date.now() - startTime;
      this.logger.error(
        `Node execution failed: ${node.id} after ${executionTime}ms`,
        error,
      );
      throw error;
    }
  }

  /**
   * Validate node configuration
   */
  validateNode(node: Node): boolean {
    try {
      switch (node.type) {
        case 'datasource':
          return this.dataSourceExecutor.validate(node as DataSourceNode);
        case 'transform':
          return this.transformExecutor.validate(node as TransformNode);
        case 'aggregate':
          return this.aggregateExecutor.validate(node as AggregateNode);
        case 'filter':
          return this.filterExecutor.validate(node as FilterNode);
        case 'cache':
          return this.cacheExecutor.validate(node as CacheNode);
        case 'merge':
          return this.mergeExecutor.validate(node as MergeNode);
        case 'split':
          return this.splitExecutor.validate(node as SplitNode);
        case 'conditional':
          return this.conditionalExecutor.validate(node as ConditionalNode);
        default:
          return false;
      }
    } catch (error) {
      this.logger.error(`Node validation failed: ${node.id}`, error);
      return false;
    }
  }

  /**
   * Get supported node types
   */
  getSupportedTypes(): string[] {
    return [
      'datasource',
      'transform',
      'aggregate',
      'filter',
      'cache',
      'merge',
      'split',
      'conditional',
    ];
  }
}