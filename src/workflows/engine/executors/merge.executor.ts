import { Injectable, Logger } from '@nestjs/common';
import { WorkflowExecutionContext } from '../workflow-execution-context';
import type { MergeNode } from '../../schemas/workflow.schema';
import type { NodeExecutionResult } from '../node-executor';
import merge from 'lodash/merge';
import zip from 'lodash/zip';

@Injectable()
export class MergeExecutor {
  private readonly logger = new Logger(MergeExecutor.name);

  async execute(
    node: MergeNode,
    inputData: any,
    context: WorkflowExecutionContext,
  ): Promise<NodeExecutionResult> {
    const startTime = Date.now();

    try {
      const { strategy, keys } = node.config;
      let result: any;

      switch (strategy) {
        case 'object-merge':
          result = this.executeObjectMerge(inputData, keys);
          break;
        case 'array-concat':
          result = this.executeArrayConcat(inputData);
          break;
        case 'zip':
          result = this.executeZip(inputData);
          break;
        default:
          throw new Error(`Unsupported merge strategy: ${strategy}`);
      }

      return {
        data: result,
        metrics: {
          executionTime: Date.now() - startTime,
          itemsProcessed: this.countItems(inputData),
        },
      };
    } catch (error) {
      this.logger.error(`Merge execution failed for node ${node.id}`, error);
      throw error;
    }
  }

  validate(node: MergeNode): boolean {
    const validStrategies = ['object-merge', 'array-concat', 'zip'];
    if (!validStrategies.includes(node.config.strategy)) {
      throw new Error(`Invalid merge strategy: ${node.config.strategy}`);
    }
    return true;
  }

  private executeObjectMerge(data: any, keys?: string[]): any {
    if (keys && Array.isArray(keys)) {
      // Merge specific keys from input object
      const result = {};
      keys.forEach(key => {
        if (data[key] !== undefined) {
          merge(result, data[key]);
        }
      });
      return result;
    }

    if (Array.isArray(data)) {
      // Merge all objects in array
      return data.reduce((acc, item) => merge(acc, item), {});
    }

    if (data && typeof data === 'object') {
      // Merge all values in object
      return Object.values(data).reduce((acc, item) => merge(acc, item), {});
    }

    return data;
  }

  private executeArrayConcat(data: any): any {
    const arrays: any[] = [];

    if (Array.isArray(data)) {
      arrays.push(...data.filter(item => Array.isArray(item)));
    } else if (data && typeof data === 'object') {
      Object.values(data).forEach(value => {
        if (Array.isArray(value)) {
          arrays.push(...value);
        }
      });
    }

    return arrays.length > 0 ? [].concat(...arrays) : [];
  }

  private executeZip(data: any): any {
    if (!Array.isArray(data)) {
      return data;
    }

    const arrays = data.filter(item => Array.isArray(item));
    if (arrays.length === 0) {
      return [];
    }

    return zip(...arrays);
  }

  private countItems(data: any): number {
    if (Array.isArray(data)) {
      return data.length;
    } else if (data && typeof data === 'object') {
      return Object.keys(data).length;
    }
    return 1;
  }
}