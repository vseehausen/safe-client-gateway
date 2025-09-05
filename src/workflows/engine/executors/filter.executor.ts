import { Injectable, Logger } from '@nestjs/common';
import { WorkflowExecutionContext } from '../workflow-execution-context';
import type { FilterNode } from '../../schemas/workflow.schema';
import type { NodeExecutionResult } from '../node-executor';

@Injectable()
export class FilterExecutor {
  private readonly logger = new Logger(FilterExecutor.name);

  async execute(
    node: FilterNode,
    inputData: any,
    context: WorkflowExecutionContext,
  ): Promise<NodeExecutionResult> {
    const startTime = Date.now();

    try {
      const { conditions, logic = 'and' } = node.config;
      let result: any;

      if (Array.isArray(inputData)) {
        result = inputData.filter(item => 
          this.evaluateConditions(item, conditions, logic, context)
        );
      } else {
        // Single item filtering
        result = this.evaluateConditions(inputData, conditions, logic, context) 
          ? inputData 
          : null;
      }

      return {
        data: result,
        metrics: {
          executionTime: Date.now() - startTime,
          itemsProcessed: Array.isArray(inputData) ? inputData.length : 1,
        },
      };
    } catch (error) {
      this.logger.error(`Filter execution failed for node ${node.id}`, error);
      throw error;
    }
  }

  validate(node: FilterNode): boolean {
    if (!node.config.conditions || node.config.conditions.length === 0) {
      throw new Error(`Filter node ${node.id} has no conditions configured`);
    }
    return true;
  }

  private evaluateConditions(
    item: any,
    conditions: any[],
    logic: 'and' | 'or',
    context: WorkflowExecutionContext,
  ): boolean {
    const results = conditions.map(condition => {
      const { field, operator, value } = condition;
      const itemValue = this.getNestedValue(item, field);
      return this.evaluateCondition(itemValue, operator, value);
    });

    return logic === 'and' ? results.every(Boolean) : results.some(Boolean);
  }

  private evaluateCondition(itemValue: any, operator: string, conditionValue: any): boolean {
    switch (operator) {
      case 'eq': return itemValue === conditionValue;
      case 'ne': return itemValue !== conditionValue;
      case 'gt': return itemValue > conditionValue;
      case 'lt': return itemValue < conditionValue;
      case 'gte': return itemValue >= conditionValue;
      case 'lte': return itemValue <= conditionValue;
      case 'in': return Array.isArray(conditionValue) && conditionValue.includes(itemValue);
      case 'nin': return Array.isArray(conditionValue) && !conditionValue.includes(itemValue);
      case 'exists': return itemValue !== null && itemValue !== undefined;
      default: return false;
    }
  }

  private getNestedValue(obj: any, path: string): any {
    return path.split('.').reduce((current, key) => {
      return current && current[key] !== undefined ? current[key] : undefined;
    }, obj);
  }
}