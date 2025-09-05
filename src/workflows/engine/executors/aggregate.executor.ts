import { Injectable, Logger } from '@nestjs/common';
import { WorkflowExecutionContext } from '../workflow-execution-context';
import type { AggregateNode } from '../../schemas/workflow.schema';
import type { NodeExecutionResult } from '../node-executor';
import merge from 'lodash/merge';
import groupBy from 'lodash/groupBy';

@Injectable()
export class AggregateExecutor {
  private readonly logger = new Logger(AggregateExecutor.name);

  async execute(
    node: AggregateNode,
    inputData: any,
    context: WorkflowExecutionContext,
  ): Promise<NodeExecutionResult> {
    const startTime = Date.now();

    try {
      const { strategy, groupBy: groupByField, fields } = node.config;
      let result: any;

      switch (strategy) {
        case 'merge':
          result = this.executeMerge(inputData);
          break;
        case 'concat':
          result = this.executeConcat(inputData);
          break;
        case 'sum':
          result = this.executeSum(inputData, fields);
          break;
        case 'average':
          result = this.executeAverage(inputData, fields);
          break;
        case 'min':
          result = this.executeMin(inputData, fields);
          break;
        case 'max':
          result = this.executeMax(inputData, fields);
          break;
        default:
          throw new Error(`Unsupported aggregate strategy: ${strategy}`);
      }

      return {
        data: result,
        metrics: {
          executionTime: Date.now() - startTime,
          itemsProcessed: Array.isArray(inputData) ? inputData.length : 1,
        },
      };
    } catch (error) {
      this.logger.error(`Aggregate execution failed for node ${node.id}`, error);
      throw error;
    }
  }

  validate(node: AggregateNode): boolean {
    const validStrategies = ['merge', 'concat', 'sum', 'average', 'min', 'max'];
    if (!validStrategies.includes(node.config.strategy)) {
      throw new Error(`Invalid aggregate strategy: ${node.config.strategy}`);
    }
    return true;
  }

  private executeMerge(data: any): any {
    if (Array.isArray(data)) {
      return data.reduce((acc, item) => merge(acc, item), {});
    }
    return data;
  }

  private executeConcat(data: any): any {
    if (Array.isArray(data)) {
      return data.reduce((acc, item) => {
        if (Array.isArray(item)) {
          return acc.concat(item);
        }
        return acc.concat([item]);
      }, []);
    }
    return [data];
  }

  private executeSum(data: any, fields?: string[]): any {
    if (!Array.isArray(data)) return data;
    
    if (fields) {
      const result = {};
      fields.forEach(field => {
        result[field] = data.reduce((sum, item) => {
          const value = this.getNestedValue(item, field);
          return sum + (Number(value) || 0);
        }, 0);
      });
      return result;
    }
    
    return data.reduce((sum, item) => sum + (Number(item) || 0), 0);
  }

  private executeAverage(data: any, fields?: string[]): any {
    if (!Array.isArray(data) || data.length === 0) return data;
    
    if (fields) {
      const result = {};
      fields.forEach(field => {
        const sum = data.reduce((sum, item) => {
          const value = this.getNestedValue(item, field);
          return sum + (Number(value) || 0);
        }, 0);
        result[field] = sum / data.length;
      });
      return result;
    }
    
    const sum = data.reduce((sum, item) => sum + (Number(item) || 0), 0);
    return sum / data.length;
  }

  private executeMin(data: any, fields?: string[]): any {
    if (!Array.isArray(data) || data.length === 0) return data;
    
    if (fields) {
      const result = {};
      fields.forEach(field => {
        result[field] = Math.min(
          ...data.map(item => Number(this.getNestedValue(item, field)) || 0)
        );
      });
      return result;
    }
    
    return Math.min(...data.map(item => Number(item) || 0));
  }

  private executeMax(data: any, fields?: string[]): any {
    if (!Array.isArray(data) || data.length === 0) return data;
    
    if (fields) {
      const result = {};
      fields.forEach(field => {
        result[field] = Math.max(
          ...data.map(item => Number(this.getNestedValue(item, field)) || 0)
        );
      });
      return result;
    }
    
    return Math.max(...data.map(item => Number(item) || 0));
  }

  private getNestedValue(obj: any, path: string): any {
    return path.split('.').reduce((current, key) => {
      return current && current[key] !== undefined ? current[key] : undefined;
    }, obj);
  }
}