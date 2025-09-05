import { Injectable, Logger } from '@nestjs/common';
import { WorkflowExecutionContext } from '../workflow-execution-context';
import type { SplitNode } from '../../schemas/workflow.schema';
import type { NodeExecutionResult } from '../node-executor';

@Injectable()
export class SplitExecutor {
  private readonly logger = new Logger(SplitExecutor.name);

  async execute(
    node: SplitNode,
    inputData: any,
    context: WorkflowExecutionContext,
  ): Promise<NodeExecutionResult> {
    const startTime = Date.now();

    try {
      const { branches } = node.config;
      const result = {};

      Object.entries(branches).forEach(([branchName, branchConfig]) => {
        if (branchConfig.condition) {
          // Conditional branch
          if (this.evaluateCondition(inputData, branchConfig.condition)) {
            result[branchName] = inputData;
          }
        } else {
          // Always true branch
          result[branchName] = inputData;
        }
      });

      return {
        data: result,
        metrics: {
          executionTime: Date.now() - startTime,
          itemsProcessed: Object.keys(result).length,
        },
      };
    } catch (error) {
      this.logger.error(`Split execution failed for node ${node.id}`, error);
      throw error;
    }
  }

  validate(node: SplitNode): boolean {
    if (!node.config.branches || Object.keys(node.config.branches).length === 0) {
      throw new Error(`Split node ${node.id} has no branches configured`);
    }
    return true;
  }

  private evaluateCondition(data: any, condition: any): boolean {
    const { field, operator, value } = condition;
    const dataValue = this.getNestedValue(data, field);

    switch (operator) {
      case 'eq': return dataValue === value;
      case 'ne': return dataValue !== value;
      case 'gt': return dataValue > value;
      case 'lt': return dataValue < value;
      case 'gte': return dataValue >= value;
      case 'lte': return dataValue <= value;
      case 'in': return Array.isArray(value) && value.includes(dataValue);
      case 'nin': return Array.isArray(value) && !value.includes(dataValue);
      case 'exists': return dataValue !== null && dataValue !== undefined;
      default: return false;
    }
  }

  private getNestedValue(obj: any, path: string): any {
    return path.split('.').reduce((current, key) => {
      return current && current[key] !== undefined ? current[key] : undefined;
    }, obj);
  }
}